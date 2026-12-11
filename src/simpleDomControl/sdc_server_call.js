import { uuidv4 } from "./sdc_utils.js";
import { trigger } from "./sdc_events.js";

let IS_CONNECTED = false;
let IS_CONNECTING = false;
let SDC_SOCKET = null;
let OPEN_REQUESTS = {};

/**
 * Server methods receive the arguments as keyword arguments, so they must be an
 * object. Other values are passed as ``arg0``.
 */
function normalizeArgs(args) {
  if (args === undefined || args === null) {
    return {};
  }
  if (typeof args !== "object" || Array.isArray(args)) {
    return { arg0: args };
  }
  return args;
}

/**
 * Calls the server method ``funcName`` of a controller's view.
 *
 * @param {object} [options]
 * @param {function} [options.onProgress] - called with every value the method sends with
 *   ``send_progress(channel, data)``, before the promise resolves (over HTTP all at once).
 * @param {number} [options.timeout] - milliseconds; the promise rejects with ``{timeout: true}``.
 *   Default: ``window.SDC_SERVER_CALL_TIMEOUT`` or none; ``0`` means none. The server is not stopped.
 * @returns {Promise} the method's return value
 */
export function callServer(app, controller, parsedContentUrl, funcName, args, options = {}) {
  args = normalizeArgs(args);
  options = { ...(options || {}) };
  // ``timeout: 0`` switches the global default off; undefined/null uses it.
  options.timeout = options.timeout ?? window.SDC_SERVER_CALL_TIMEOUT;
  if (window.SERVER_CALL_VIA_WEB_SOCKET) {
    return socketCallServer(app, controller, funcName, args, options);
  } else {
    return postCallServer(parsedContentUrl, funcName, args, options);
  }
}

function timeoutError() {
  return { timeout: true };
}

/** An error in the caller's onProgress must neither fail the call nor leave it pending. */
function reportProgress(onProgress, value) {
  if (!onProgress) {
    return;
  }
  try {
    onProgress(value);
  } catch (e) {
    console.error("serverCall onProgress failed:", e);
  }
}

export function isConnected() {
  if (window.SERVER_CALL_VIA_WEB_SOCKET) {
    return socketIsConnected();
  } else {
    return Promise.resolve(true);
  }
}

export function close() {
  if (window.SERVER_CALL_VIA_WEB_SOCKET) {
    socketClose();
  }
}

function postCallServer(parsedContentUrl, funcName, args, options) {
  args = {
    data: JSON.stringify(args),
    _sdc_func_name: funcName,
    _method: "sdc_server_call",
  };
  const request = {
    url: parsedContentUrl,
    data: args,
    beforeSend: function (xhr, settings) {
      xhr.setRequestHeader("X-CSRFToken", window.CSRF_TOKEN);
    },
  };
  if (options.timeout) {
    request.timeout = options.timeout;
  }
  return $.post(request)
    .then((res) => {
      // Over HTTP the progress values come with the result.
      (res["_sdc_progress"] || []).forEach((value) => reportProgress(options.onProgress, value));
      const data = res["_return_data"];
      _handle_response(data);
      return data;
    })
    .catch((res) => {
      if (res && res.statusText === "timeout") {
        throw timeoutError();
      }
      const data = res.responseJSON || {};
      data.is_error = true;
      _handle_response(data);
      throw res;
    });
}

function socketCallServer(app, controller, funcName, args, options) {
  let id = uuidv4();
  isConnected().then(() => {
    SDC_SOCKET.send(
      JSON.stringify({
        event: "sdc_call",
        id: id,
        controller: controller,
        app: app,
        function: funcName,
        args: args,
      }),
    );
  });

  return new Promise((resolve, reject) => {
    const request = { resolve, reject, onProgress: options.onProgress, timer: null };
    if (options.timeout) {
      request.timer = setTimeout(() => {
        // A late reply finds no entry and is ignored.
        delete OPEN_REQUESTS[id];
        reject(timeoutError());
      }, options.timeout);
    }
    OPEN_REQUESTS[id] = request;
  });
}

/** Removes the open request ``id`` and returns it (or undefined). */
function takeRequest(id) {
  const request = id && OPEN_REQUESTS[id];
  if (request) {
    clearTimeout(request.timer);
    delete OPEN_REQUESTS[id];
  }
  return request;
}

function _connect() {
  IS_CONNECTING = true;
  return new Promise((resolve) => {
    if (window.location.protocol === "https:") {
      SDC_SOCKET = new WebSocket(`wss://${window.location.host}/sdc_ws/ws/`);
    } else {
      SDC_SOCKET = new WebSocket(`ws://${window.location.host}/sdc_ws/ws/`);
    }

    SDC_SOCKET.onmessage = function (e) {
      let data = JSON.parse(e.data);
      _handle_response(data);
    };

    SDC_SOCKET.onclose = function () {
      if (IS_CONNECTED) {
        console.error("SDC Socket closed unexpectedly");
      }
      IS_CONNECTED = false;
      for (const key of Object.keys(OPEN_REQUESTS)) {
        takeRequest(key).reject({});
      }

      setTimeout(() => {
        _connect();
      }, 1000);
    };

    SDC_SOCKET.onerror = function (err) {
      console.error(
        "Socket encountered error: ",
        err.message,
        "Closing socket",
      );
      if (IS_CONNECTED) {
        try {
          SDC_SOCKET.close();
        } catch (e) {}
      }
    };

    SDC_SOCKET.onopen = function () {
      IS_CONNECTED = true;
      IS_CONNECTING = false;
      resolve();
    };
  });
}

function _handle_response(data) {
  if (!data) {
    data = {};
  }
  if (data.is_error) {
    if (data.msg || data.header) {
      trigger("pushErrorMsg", data.header || "", data.msg || "");
    }
    const request = takeRequest(data.id);
    if (request) {
      request.reject(data.data || null);
    }
  } else if (data.type === "sdc_progress") {
    const request = data.id && OPEN_REQUESTS[data.id];
    if (request) {
      reportProgress(request.onProgress, data.data);
    }
  } else {
    if (data.msg || data.header) {
      trigger("pushMsg", data.header || "", data.msg || "");
    }

    if (data.type && data.type === "sdc_recall") {
      // Like over HTTP: msg/header in the return value of the server method show a message.
      const { data: returnData } = data;
      if (returnData && typeof returnData === "object" && (returnData.msg || returnData.header)) {
        trigger("pushMsg", returnData.header || "", returnData.msg || "");
      }
      const request = takeRequest(data.id);
      if (request) {
        request.resolve(data.data);
      }
    } else if (data.type && data.type === "sdc_event") {
      let { event } = data;
      if (event) {
        trigger(event, data.payload);
      }
    } else if (data.type && data.type === "sdc_redirect") {
      trigger("onNavLink", data.link);
    }
  }
}

function socketClose() {
  if (IS_CONNECTED) {
    IS_CONNECTED = false;
    try {
      SDC_SOCKET.close();
    } catch (e) {}
  }
}

function socketIsConnected() {
  return new Promise((resolve) => {
    if (IS_CONNECTED) {
      return resolve();
    } else if (IS_CONNECTING) {
      setTimeout(() => {
        isConnected().then(() => {
          resolve();
        });
      }, 200);
    } else {
      return resolve(_connect());
    }
  });
}
