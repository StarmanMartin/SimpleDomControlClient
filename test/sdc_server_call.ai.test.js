/**
 * @jest-environment jsdom
 */
import { jest } from "@jest/globals";
import $ from "jquery";

window.$ = $;
global.$ = $;

const FROZEN_NOW = new Date("2026-04-03T10:15:30.000Z");

class EventSink {
  constructor() {
    this.calls = [];
  }

  pushMsg(...args) {
    this.calls.push(["pushMsg", ...args]);
  }

  pushErrorMsg(...args) {
    this.calls.push(["pushErrorMsg", ...args]);
  }

  onNavLink(...args) {
    this.calls.push(["onNavLink", ...args]);
  }

  serverEvent(...args) {
    this.calls.push(["serverEvent", ...args]);
  }
}

class MockWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.send = jest.fn();
    this.close = jest.fn(() => {
      if (this.onclose) {
        this.onclose({ code: 1000, reason: "client-close" });
      }
    });
    MockWebSocket.instances.push(this);
  }

  emitOpen() {
    this.onopen && this.onopen();
  }

  emitMessage(data) {
    this.onmessage && this.onmessage({ data: JSON.stringify(data) });
  }

  emitClose(event = { code: 1006, reason: "server-close" }) {
    this.onclose && this.onclose(event);
  }
}

async function loadFreshModules() {
  jest.resetModules();
  window.$ = $;
  global.$ = $;
  const events = await import("../src/simpleDomControl/sdc_events.js");
  const serverCall = await import("../src/simpleDomControl/sdc_server_call.js");
  return { events, serverCall };
}

async function createEventSink(events) {
  const sink = new EventSink();
  ["pushMsg", "pushErrorMsg", "onNavLink", "serverEvent"].forEach((eventName) => {
    events.setEvent(eventName);
    events.on(eventName, sink);
  });
  return sink;
}

describe("sdc_server_call", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(FROZEN_NOW);
    jest.restoreAllMocks();
    window.CSRF_TOKEN = "csrf-token";
    window.SERVER_CALL_VIA_WEB_SOCKET = false;
    MockWebSocket.instances = [];
    global.WebSocket = MockWebSocket;
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    delete global.WebSocket;
  });

  test("posts server calls and forwards success messages", async () => {
    const { events, serverCall } = await loadFreshModules();
    const sink = await createEventSink(events);
    const postSpy = jest.spyOn($, "post").mockImplementation((options) => {
      const xhr = { setRequestHeader: jest.fn() };
      options.beforeSend(xhr, options);
      expect(xhr.setRequestHeader).toHaveBeenCalledWith("X-CSRFToken", "csrf-token");
      return Promise.resolve({
        _return_data: {
          header: "Saved",
          msg: "Server accepted request",
          data: { id: 7 },
        },
      });
    });

    const result = await serverCall.callServer(
      "demo_app",
      "demo-controller",
      "/sdc_view/demo_app",
      "saveItem",
      { name: "Ada" },
    );

    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/sdc_view/demo_app",
        data: {
          data: JSON.stringify({ name: "Ada" }),
          _sdc_func_name: "saveItem",
          _method: "sdc_server_call",
        },
      }),
    );
    expect(result).toEqual({
      header: "Saved",
      msg: "Server accepted request",
      data: { id: 7 },
    });
    expect(sink.calls).toEqual([["pushMsg", "Saved", "Server accepted request"]]);
  });

  test("marks failed post responses as errors and forwards error messages", async () => {
    const { events, serverCall } = await loadFreshModules();
    const sink = await createEventSink(events);
    const responseError = {
      responseJSON: {
        header: "Invalid",
        msg: "Payload was rejected",
      },
    };

    jest.spyOn($, "post").mockRejectedValue(responseError);

    await expect(
      serverCall.callServer(
        "demo_app",
        "demo-controller",
        "/sdc_view/demo_app",
        "saveItem",
        { bad: true },
      ),
    ).rejects.toBe(responseError);

    expect(responseError.responseJSON.is_error).toBe(true);
    expect(sink.calls).toEqual([["pushErrorMsg", "Invalid", "Payload was rejected"]]);
  });

  test("sends websocket calls, resolves recalls, and forwards server events", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const { events, serverCall } = await loadFreshModules();
    const sink = await createEventSink(events);

    const connection = serverCall.isConnected();
    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0];
    expect(socket.url).toBe("ws://localhost/sdc_ws/ws/");
    socket.emitOpen();
    await connection;

    const responsePromise = serverCall.callServer(
      "demo_app",
      "demo-controller",
      "/ignored",
      "loadDashboard",
      { filter: "recent" },
    );

    await Promise.resolve();

    expect(socket.send).toHaveBeenCalledTimes(1);
    const requestPayload = JSON.parse(socket.send.mock.calls[0][0]);
    expect(requestPayload).toMatchObject({
      event: "sdc_call",
      controller: "demo-controller",
      app: "demo_app",
      function: "loadDashboard",
      args: { filter: "recent" },
    });

    socket.emitMessage({
      header: "Ready",
      msg: "Dashboard loaded",
      type: "sdc_event",
      event: "serverEvent",
      payload: { generatedAt: FROZEN_NOW.toISOString() },
    });
    socket.emitMessage({
      id: requestPayload.id,
      type: "sdc_recall",
      data: {
        rows: 3,
        generatedAt: FROZEN_NOW.toISOString(),
      },
    });

    await expect(responsePromise).resolves.toEqual({
      rows: 3,
      generatedAt: "2026-04-03T10:15:30.000Z",
    });
    expect(sink.calls).toEqual([
      ["pushMsg", "Ready", "Dashboard loaded"],
      ["serverEvent", { generatedAt: "2026-04-03T10:15:30.000Z" }],
    ]);
  });

  test("forwards websocket redirects through onNavLink", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const { events, serverCall } = await loadFreshModules();
    const sink = await createEventSink(events);

    const connection = serverCall.isConnected();
    const socket = MockWebSocket.instances[0];
    socket.emitOpen();
    await connection;

    socket.emitMessage({
      type: "sdc_redirect",
      link: "/target/path",
    });

    expect(sink.calls).toEqual([["onNavLink", "/target/path"]]);
  });

  test("rejects open websocket requests on close and reconnects after one second", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const { serverCall } = await loadFreshModules();

    const pendingResponse = serverCall.callServer(
      "demo_app",
      "demo-controller",
      "/ignored",
      "loadDashboard",
      { filter: "recent" },
    );

    const firstSocket = MockWebSocket.instances[0];
    firstSocket.emitOpen();
    await Promise.resolve();

    firstSocket.emitClose({ code: 1011, reason: "server-failure" });

    await expect(pendingResponse).rejects.toEqual({});
    expect(consoleErrorSpy).toHaveBeenCalledWith("SDC Socket closed unexpectedly");

    expect(MockWebSocket.instances).toHaveLength(1);
    jest.advanceTimersByTime(1000);
    expect(MockWebSocket.instances).toHaveLength(2);
  });

  async function openSocket(serverCall) {
    const connection = serverCall.isConnected();
    const socket = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    socket.emitOpen();
    await connection;
    return socket;
  }

  test("passes websocket progress to onProgress before resolving", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const { serverCall } = await loadFreshModules();
    const socket = await openSocket(serverCall);
    const progress = [];

    const response = serverCall.callServer("demo_app", "demo-controller", "/ignored", "longJob", {}, {
      onProgress: (value) => progress.push(value),
    });
    await Promise.resolve();
    const { id } = JSON.parse(socket.send.mock.calls[0][0]);

    socket.emitMessage({ id, type: "sdc_progress", data: { step: 0 } });
    socket.emitMessage({ id: "other-call", type: "sdc_progress", data: { step: 9 } });
    socket.emitMessage({ id, type: "sdc_progress", data: { step: 1 } });
    expect(progress).toEqual([{ step: 0 }, { step: 1 }]);
    socket.emitMessage({ id, type: "sdc_recall", data: "done" });

    await expect(response).resolves.toBe("done");
    socket.emitMessage({ id, type: "sdc_progress", data: { step: 2 } });
    expect(progress).toEqual([{ step: 0 }, { step: 1 }]);
  });

  test("progress without onProgress is ignored", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const { serverCall } = await loadFreshModules();
    const socket = await openSocket(serverCall);

    const response = serverCall.callServer("demo_app", "demo-controller", "/ignored", "longJob", {});
    await Promise.resolve();
    const { id } = JSON.parse(socket.send.mock.calls[0][0]);
    socket.emitMessage({ id, type: "sdc_progress", data: 1 });
    socket.emitMessage({ id, type: "sdc_recall", data: "done" });
    await expect(response).resolves.toBe("done");
  });

  test("websocket timeout rejects and ignores a late reply", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const { serverCall } = await loadFreshModules();
    const socket = await openSocket(serverCall);
    const onProgress = jest.fn();

    const response = serverCall.callServer("demo_app", "demo-controller", "/ignored", "slow", {}, {
      timeout: 500,
      onProgress,
    });
    await Promise.resolve();
    const { id } = JSON.parse(socket.send.mock.calls[0][0]);

    jest.advanceTimersByTime(499);
    socket.emitMessage({ id, type: "sdc_progress", data: 1 });
    jest.advanceTimersByTime(1);
    await expect(response).rejects.toEqual({ timeout: true });

    socket.emitMessage({ id, type: "sdc_progress", data: 2 });
    socket.emitMessage({ id, type: "sdc_recall", data: "late" });
    expect(onProgress.mock.calls).toEqual([[1]]);
  });

  test("a reply clears the timeout", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const { serverCall } = await loadFreshModules();
    const socket = await openSocket(serverCall);

    const response = serverCall.callServer("demo_app", "demo-controller", "/ignored", "fast", {}, {
      timeout: 500,
    });
    await Promise.resolve();
    const { id } = JSON.parse(socket.send.mock.calls[0][0]);
    socket.emitMessage({ id, type: "sdc_recall", data: "ok" });
    await expect(response).resolves.toBe("ok");
    expect(jest.getTimerCount()).toBe(0);
  });

  test("the global default timeout applies", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    window.SDC_SERVER_CALL_TIMEOUT = 100;
    try {
      const { serverCall } = await loadFreshModules();
      await openSocket(serverCall);
      const response = serverCall.callServer("demo_app", "demo-controller", "/ignored", "slow", {});
      jest.advanceTimersByTime(100);
      await expect(response).rejects.toEqual({ timeout: true });
    } finally {
      delete window.SDC_SERVER_CALL_TIMEOUT;
    }
  });

  test("replays http progress before resolving", async () => {
    const { serverCall } = await loadFreshModules();
    const postSpy = jest.spyOn($, "post").mockResolvedValue({
      _return_data: "done",
      _sdc_progress: [{ step: 0 }, { step: 1 }],
    });
    const order = [];

    const result = await serverCall
      .callServer("demo_app", "demo-controller", "/sdc_view/demo_app", "longJob", {}, {
        onProgress: (value) => order.push(value),
        timeout: 2000,
      })
      .then((value) => {
        order.push(value);
        return value;
      });

    expect(result).toBe("done");
    expect(order).toEqual([{ step: 0 }, { step: 1 }, "done"]);
    expect(postSpy.mock.calls[0][0].timeout).toBe(2000);
  });

  test("http timeout rejects with {timeout: true} and no error message", async () => {
    const { events, serverCall } = await loadFreshModules();
    const sink = await createEventSink(events);
    jest.spyOn($, "post").mockRejectedValue({ statusText: "timeout" });

    await expect(
      serverCall.callServer("demo_app", "demo-controller", "/sdc_view/demo_app", "slow", {}, { timeout: 10 }),
    ).rejects.toEqual({ timeout: true });
    expect(sink.calls).toEqual([]);
  });

  test("a failing onProgress neither rejects nor blocks the call", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const { serverCall } = await loadFreshModules();
    const socket = await openSocket(serverCall);

    const response = serverCall.callServer("demo_app", "demo-controller", "/ignored", "job", {}, {
      onProgress: () => {
        throw new Error("ui broke");
      },
    });
    await Promise.resolve();
    const { id } = JSON.parse(socket.send.mock.calls[0][0]);
    socket.emitMessage({ id, type: "sdc_progress", data: 1 });
    socket.emitMessage({ id, type: "sdc_recall", data: "done" });
    await expect(response).resolves.toBe("done");
    expect(consoleErrorSpy).toHaveBeenCalled();

    jest.spyOn($, "post").mockResolvedValue({ _return_data: "ok", _sdc_progress: [1] });
    window.SERVER_CALL_VIA_WEB_SOCKET = false;
    await expect(
      serverCall.callServer("demo_app", "demo-controller", "/x", "job", {}, {
        onProgress: () => {
          throw new Error("ui broke");
        },
      }),
    ).resolves.toBe("ok");
  });

  test("timeout undefined keeps the global default, 0 switches it off", async () => {
    window.SERVER_CALL_VIA_WEB_SOCKET = true;
    window.SDC_SERVER_CALL_TIMEOUT = 100;
    try {
      const { serverCall } = await loadFreshModules();
      const socket = await openSocket(serverCall);
      const withDefault = serverCall.callServer("a", "c", "/x", "slow", {}, { timeout: undefined });
      const without = serverCall.callServer("a", "c", "/x", "slow", {}, { timeout: 0 });
      jest.advanceTimersByTime(100);
      await expect(withDefault).rejects.toEqual({ timeout: true });
      await Promise.resolve();
      const { id } = JSON.parse(socket.send.mock.calls[1][0]);
      socket.emitMessage({ id, type: "sdc_recall", data: "late but fine" });
      await expect(without).resolves.toBe("late but fine");
    } finally {
      delete window.SDC_SERVER_CALL_TIMEOUT;
    }
  });
});
