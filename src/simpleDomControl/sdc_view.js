import {
  controllerFactory,
  prepareRefreshProcess,
  runControlFlowFunctions,
  updateEventAndTriggerOnRefresh,
} from "./sdc_controller.js";
import { getUrlParam, prepareData } from "./sdc_params.js";
import { app } from "./sdc_main.js";
import { trigger } from "./sdc_events.js";

/**
 * List of HTML files.
 * @type {{}}
 */
let htmlFiles = {};

// A redirect is a navigation result, not HTML to render or cache.
export const VIEW_REDIRECT = Symbol("view redirect");

export const DATA_CONTROLLER_KEY = "_controller_";
export const CONTROLLER_CLASS = "_sdc_controller_";

export function cleanCache() {
  htmlFiles = {};
}

/**
 * findSdcTgs Finds all registered tags in a container. But it ignores
 * registered tags in registered tags. It collects all those
 * doms and returns a list of objects containing also the tag name the dom and the tag
 * names of the super controller
 *
 * @param {jquery} $container - jQuery container
 * @param {Array<string>} tagNameList - a string list with tag names.
 * @param {AbstractSDC} parentController - controller in surrounding
 * @return {Array} - a array of objects with all register tags found
 */
function findSdcTgs($container, tagNameList, parentController) {
  if (!$container) {
    return [];
  }
  let $children = $container.children();
  let emptyList = [];
  $children.each(function (_, element) {
    let $element = $(element);
    let tagName = $element.prop("tagName").toLowerCase().split("_");
    if ($.inArray(tagName[0], tagNameList) >= 0) {
      emptyList.push({
        tag: tagName[0],
        super: tagName.splice(1) || [],
        dom: $element,
      });
    } else if (tagName[0].startsWith("this.")) {
      $element.addClass(
        `_bind_to_update_handler sdc_uuid_${parentController._uuid}`,
      );
    } else {
      emptyList = emptyList.concat(
        findSdcTgs($element, tagNameList, parentController),
      );
    }
  });

  return emptyList;
}

/**
 * replacePlaceholderController fills the parameter of the content
 * url this function uses the tag parameter
 *
 * @param controller - controller object
 * @param url - the origin content URL
 * @param urlValues - values for the url placeholder. In same order!!
 * @returns {string} - the correct URL with prefix.
 */
function replacePlaceholderController(controller, url, urlValues) {
  for (let key_idx in controller._urlParams) {
    if (Object.hasOwn(controller._urlParams, key_idx)) {
      let key = controller._urlParams[key_idx];
      let re = RegExp("%\\(" + key + "\\)\\w", "gm");
      const val = urlValues[key];
      if(!val) {
        console.warn(`${key} is not set for controller ${ controller._tagName }`);
      }
      url = url.replace(re, val);
    }
  }

  return url;
}

/**
 * parseContentResponse normalizes the answer of a ``_method=content`` request.
 * The server sends ``{html, data}`` as JSON (jQuery parses it already). A plain
 * HTML answer is treated as ``{html, data: {}}``.
 *
 * @param {*} response - the response body.
 * @returns {{html: string, data: *}}
 */
function parseContentResponse(response) {
  if (response && typeof response === "object" && "html" in response) {
    return { html: response.html, data: response.data ?? {} };
  }
  return { html: response, data: {} };
}

/**
 * loadHTMLFile loads the HTML content file from the server via ajax request.
 *
 * If the HTML file is loaded already the function takes no action.
 *
 * @param {AbstractSDC} controller - a content URL from the controller.
 * @param {object} args - get args.
 * @returns {Promise<{html: string, data: *}|Boolean|Symbol>} - waits for the file to be loaded.
 * Resolves with the content object, ``false`` if the controller has no content URL or
 * ``VIEW_REDIRECT`` if the server redirected.
 */
function loadHTMLFile(controller, args) {
  const { contentUrl, _tagName, contentReload } = controller;
  if (!contentUrl) {
    return Promise.resolve(false);
  } else if (htmlFiles[_tagName]) {
    controller.autoRedirect = null;
    return Promise.resolve(htmlFiles[_tagName]);
  }

  args.VERSION = app.VERSION;
  args._method = "content";

  return $.get(contentUrl, args)
    .then(function (response) {
      controller.autoRedirect = null;
      const content = parseContentResponse(response);
      if (!contentReload) {
        htmlFiles[_tagName] = content;
      }

      return content;
    })
    .catch(function (err) {
      if (err.status === 301) {
        const data = err.responseJSON;
        controller.autoRedirect = data["url-link"];
        trigger("_RedirectOnView", controller.autoRedirect);
        return VIEW_REDIRECT;
      }
      controller.autoRedirect = null;
      if (typeof controller.confirmPageLoaded === "function") {
        trigger("navLoaded", { controller_name: () => err.status });
      }

      throw `<sdc-error data-code="${err.status}">${err.responseText}</sdc-error>`;
    });
}

/**
 * replaceAllTagElementsInContainer replaces all registered tags by the controller.
 * In this step the life-cycle starts.
 *
 * @param {jquery} $container - given container
 * @param {AbstractSDC} parentController - parent contoller surrounded the container
 * @param {Object} process - Process object containing the refresh process
 */
function replaceAllTagElementsInContainer(
  $container,
  parentController,
  process = null,
) {
  parentController = parentController || $container.data(DATA_CONTROLLER_KEY);
  return replaceTagElementsInContainer(
    app.tagNames,
    $container,
    parentController,
    process,
  );
}

/**
 * parseContentUrl uses the content URL prefix to marge the
 * correct URL. Also parses the url parameter
 *
 * @param {AbstractSDC} controller - controller object
 * @returns {{url: String, args: Array}} - the correct URL with prefix.
 */
function parseContentUrl(controller) {
  let url = controller.contentUrl;
  if (controller && controller._urlParams.length === 0) {
    let re = /%\(([^)]+)\)\w/gm;
    let matches;
    controller._urlParams = [];
    while ((matches = re.exec(url))) {
      controller._urlParams.push(matches[1]);
      controller.contentReload = true;
    }
  }

  let { args, params } = getUrlParam(controller, controller.$container);
  if (controller._urlParams.length) {
    url = replacePlaceholderController(controller, url, params);
  }

  controller.parsedContentUrl = url;

  return { url: url, args };
}

/**
 *
 * @param {jquery} $elem
 * @return {AbstractSDC}
 */
export function getController($elem) {
  if ($elem.hasClass(CONTROLLER_CLASS)) {
    return $elem.data(`${DATA_CONTROLLER_KEY}`);
  }
  return $elem.closest(`.${CONTROLLER_CLASS}`).data(`${DATA_CONTROLLER_KEY}`);
}

/**
 * loadFilesFromController loads the content (HTML) of a
 * Controller. If you have an alternative content URL is registered, for this
 * controller the origin content URL is ignored.
 *
 * The content is saved as jQuery object to the controller.$content property of
 * the controller.
 *
 * @param {AbstractSDC} controller - a instance of a JavaScript controller object.
 * @returns {Promise<jQuery>} - the promise waits to the files are loaded. it returns the jQuery object.
 */
export function loadFilesFromController(controller) {
  let getElements = { args: {} };
  if (controller.contentUrl) {
    getElements = parseContentUrl(controller);
    controller.contentUrl = getElements.url;
  }

  return loadHTMLFile(controller, getElements.args).then(function (content) {
    if (content === VIEW_REDIRECT) return VIEW_REDIRECT;
    if (!content) return null;
    controller.contentData = content.data;
    try {
      return $(content.html);
    } catch {
      return $("<div></div>").append(content.html);
    }
  });
}

/**
 * reloadHTMLController loads the content (HTML) of a
 * Controller. If you have an alternative content URL is registered, for this
 * controller the origin content URL is ignored.
 *
 *
 * @param {AbstractSDC} controller - a instance of a JavaScript controller object.
 *
 * @returns {Promise<{html: string, data: *}|Boolean|Symbol>} - the promise waits until the content is loaded.
 * Resolves with the content object, ``false`` if the controller has no content URL or
 * ``VIEW_REDIRECT`` if the server redirected.
 */
export function reloadHTMLController(controller) {
  if (controller.contentUrl) {
    let getElements = parseContentUrl(controller);
    controller.contentUrl = getElements.url;
    return loadHTMLFile(controller, getElements.args);
  }

  return new Promise((resolve) => {
    resolve(false);
  });
}

/**
 *
 * @param {jquery} $element
 * @param {string} tagName
 * @param {Array<string>} superTagNameList
 * @param {AbstractSDC} parentController
 * @param {Object} process - Process object containing the refresh process
 * @returns {Promise}
 */
function runReplaceTagElementsInContainer(
  $element,
  tagName,
  superTagNameList,
  parentController,
  process,
) {
  let controller = $element.data(DATA_CONTROLLER_KEY);
  if (controller) {
    return replaceAllTagElementsInContainer($element, controller, process);
  }

  controller = controllerFactory(
    parentController,
    $element,
    tagName,
    superTagNameList,
  );
  $element.data(DATA_CONTROLLER_KEY, controller);
  $element.addClass(CONTROLLER_CLASS);
  return runControlFlowFunctions(controller, process);
}

/**
 * runControllerFillContent empties the registered tag and replaces it by the controller
 * content. It sets the CSS tags for the relation with the CSS files.
 *
 * @param {AbstractSDC} controller - js controller instance
 * @param {jquery} $html - jQuery loaded content
 * @param {Object} process - Process object containing the refresh process
 * @return {Promise}
 */
export function runControllerFillContent(controller, $html, process = null) {
  if ($html && $html.length > 0) {
    controller.$container.empty();
    controller.$container.attr(controller._tagName, "");
    for (let mixinKey in controller._mixins) {
      controller.$container.attr(controller._mixins[mixinKey]._tagName, "");
    }
    controller.$container.append($html);
  }

  return replaceAllTagElementsInContainer(
    controller.$container,
    controller,
    process,
  );
}

/**
 * replaceTagElementsInContainer Finds all registered tags in a container. But it ignores
 * registered tags in registered tags. For each registered tag it loads the content.
 * Afterwards it starts the life cycle of the controller. I the next step it starts the
 * procedure for the child elements of the controller tag.
 *
 * @param {Array<string>} tagList - list of all registered tags
 * @param {jquery} $container - jQuery container to find the tags
 * @param {AbstractSDC} parentController - controller in surrounding
 * @param {Object} process - Process object containing the refresh process
 */
export function replaceTagElementsInContainer(
  tagList,
  $container,
  parentController,
  process,
) {
  return new Promise((resolve) => {
    let tagDescriptionElements = findSdcTgs(
      $container,
      tagList,
      parentController,
    );
    let tagCount = tagDescriptionElements.length;

    if (tagCount === 0) {
      return resolve();
    }

    for (
      let elementIndex = 0;
      elementIndex < tagDescriptionElements.length;
      elementIndex++
    ) {
      runReplaceTagElementsInContainer(
        tagDescriptionElements[elementIndex].dom,
        tagDescriptionElements[elementIndex].tag,
        tagDescriptionElements[elementIndex].super,
        parentController,
        process,
      ).then(() => {
        tagCount--;
        if (tagCount === 0) {
          return resolve();
        }
      });
    }
  });
}

export function reloadMethodHTML(controller, $container, process) {
  return _reloadMethodHTML(
    controller,
    $container ?? controller.$container,
    process,
  );
}

function _reloadMethodHTML(controller, $dom, process) {
  const plist = [];

  $dom
    .find(`._bind_to_update_handler.sdc_uuid_${controller._uuid}`)
    .each(function () {
      const $this = $(this);
      let result = undefined;
      if ($this.hasClass(`_with_handler`)) {
        result = $this.data("handler");
      } else {
        let controller_handler = this.tagName
          .toLowerCase()
          .replace(/^this./, "");
        if (controller[controller_handler]) {
          result = controller[controller_handler];
        }
      }

      if (typeof result === "function") {
        const newData = prepareData($this.data(), controller);
        result = result.bind(controller)(newData);
      }
      if (result) {
        plist.push(
          Promise.resolve(result).then((x) => {
            let $newContent = $(`<div></div>`);
            $newContent.append(x);

            if ($this.html() === "") {
              $this.append("<div></div>");
            }

            return app.reconcile(
              controller,
              $newContent,
              $this.children(),
              process,
            );
          }),
        );
      }
    });

  return Promise.all(plist);
}

const FORM_FIELD_KEY_ATTRS = {
  INPUT: [
    ["name", ""],
    ["type", "text"],
    ["id", ""],
  ],
  TEXTAREA: [
    ["name", ""],
    ["id", ""],
  ],
  SELECT: [
    ["name", ""],
    ["id", ""],
  ],
};

function getNodeKey(node) {
  if (node[0].nodeType === 3) {
    return `TEXT__${node[0].nodeValue}`;
  }
  const res = [node[0].tagName];
  // Form fields keep user state (value, selection) in DOM properties that
  // syncAttributes does not copy, so a kept field must be the matching one.
  // Without name/id in the key, removing the first of several textareas kept
  // the first node and gave it the second one's name (with the first's value).
  const keyAttrs = FORM_FIELD_KEY_ATTRS[node[0].nodeName];
  if (keyAttrs) {
    keyAttrs.forEach(([key, defaultValue]) => {
      const attr = node.attr(key) ?? defaultValue;
      if (attr) {
        res.push(attr);
      }
    });
  }
  return res.join("__");
}

function reconcileTree({ $element, id = [], parent = null }) {
  id.push(getNodeKey($element));
  const obj = {
    $element,
    id: id.join("::"),
    depth: id.length,
    idx: 0,
    getRealParent: () => parent,
    op: null,
    parent,
  };
  return [obj].concat(
    $element
      .contents()
      .toArray()
      .map((x) =>
        reconcileTree({
          $element: $(x),
          id: id.slice(),
          parent: obj,
        }),
      )
      .flat(),
  );
}

export function reconcile($virtualNode, $realNode) {
  const $old = reconcileTree({ $element: $realNode });
  const $new = reconcileTree({ $element: $virtualNode });
  $old.map((x, i) => (x.idx = i));
  $new.map((x, i) => (x.idx = i));
  const depth = Math.max(...$new.concat($old).map((x) => x.depth));
  const op_steps = lcbDiff($old, $new, depth);
  let toRemove = [];
  const staleNodes = new Set(
    $old.filter((x) => x.op.type === "delete").map((x) => x.$element[0]),
  );
  const restoreFocus = rememberFocus($realNode[0]);
  // Controllers of kept real nodes that get a new controller instance from
  // their virtual counterpart (syncAttributes overwrites the data link).
  const replacedControllers = [];
  window.MAIN = $realNode;
  window.OPS = op_steps;

  op_steps.forEach((op_step, i) => {
    const { op, $element } = op_step;

    if (op.type === "keep_counterpart") {
      // The root of the real tree is the reconcile target and never moves.
      if (op_step.parent) {
        placeNode(
          op.counterpart.$element[0],
          op_step.getRealParent().$element[0],
          op_step.getBefore()?.$element[0] ?? null,
          staleNodes,
        );

        const oldController = op.counterpart.$element.data(DATA_CONTROLLER_KEY);
        if (
          oldController &&
          oldController !== $element.data(DATA_CONTROLLER_KEY)
        ) {
          replacedControllers.push(oldController);
        }
      }

      syncAttributes(op.counterpart.$element, $element);
      if ($element.hasClass(CONTROLLER_CLASS)) {
        $element.data(DATA_CONTROLLER_KEY).$container = op.counterpart.$element;
        $element.data(DATA_CONTROLLER_KEY, null);
      }

      toRemove.push($element);
    } else if (op.type === "delete") {
      $element.safeRemove();
    } else if (op.type === "insert") {
      const { after, target } = op_step.op;
      if (after) {
        $element.insertAfter(after.$element);
      } else if (target) {
        target.$element.prepend($element);
      }
    }
  });

  toRemove.forEach(($element) => $element.safeRemove());
  removeReplacedControllers(replacedControllers);
  restoreFocus();
}

/**
 * Puts a kept node directly after `before` (or first in `parent`). A node that
 * is already in place is not touched: detaching it, or one of its ancestors,
 * would blur a focused field.
 *
 * @param {Node} node - kept real node
 * @param {Node} parent - its parent after the update
 * @param {Node|null} before - its previous sibling after the update
 * @param {Set<Node>} staleNodes - real nodes this reconcile deletes
 */
function placeNode(node, parent, before, staleNodes) {
  if (node.parentNode === parent) {
    let prev = node.previousSibling;
    while (prev && staleNodes.has(prev)) {
      prev = prev.previousSibling;
    }
    if (prev === before) {
      return;
    }
  }
  parent.insertBefore(node, before ? before.nextSibling : parent.firstChild);
}

/**
 * Remembers the focused element in `root` with its selection and scroll
 * position. The returned function restores them if a necessary move blurred it.
 *
 * @param {Element} root
 * @returns {function(): void}
 */
function rememberFocus(root) {
  const element = document.activeElement;
  if (!element || element === root || !root.contains(element)) {
    return () => {};
  }
  const { selectionStart, selectionEnd, selectionDirection, scrollTop } =
    element;
  return () => {
    if (!element.isConnected || document.activeElement === element) {
      return;
    }
    element.focus({ preventScroll: true });
    if (typeof selectionStart === "number") {
      element.setSelectionRange(
        selectionStart,
        selectionEnd,
        selectionDirection,
      );
    }
    element.scrollTop = scrollTop;
  };
}

/**
 * Removes controllers whose DOM node was kept by reconcile but now belongs to
 * a new controller instance. remove() also removes the controller's
 * $container, so the old controllers are detached from the kept nodes first.
 * They are removed innermost first (reverse document order): each child takes
 * itself out of its parent's child list, so a parent never removes a child a
 * second time.
 *
 * @param {Array<AbstractSDC>} controllers - in document order
 */
function removeReplacedControllers(controllers) {
  controllers.forEach((controller) => {
    controller.$container = $();
  });
  controllers.reverse().forEach((controller) => controller.remove());
}

/**
 * Replace the event listeners added by sdcDom (JSX on* props) on a kept node
 * with the listeners of its new virtual counterpart.
 */
function syncListeners(real, virtual) {
  if (!real || !virtual || (!real._sdcListeners && !virtual._sdcListeners)) {
    return;
  }
  (real._sdcListeners ?? []).forEach(([type, fn]) =>
    real.removeEventListener(type, fn),
  );
  const listeners = virtual._sdcListeners ?? [];
  listeners.forEach(([type, fn]) => real.addEventListener(type, fn));
  real._sdcListeners = listeners;
}

function syncAttributes($real, $virtual) {
  syncListeners($real[0], $virtual[0]);
  const realAttrs = $real[0].attributes ?? [];
  const virtualAttrs = $virtual[0].attributes ?? [];
  // Remove missing attrs
  [...realAttrs].forEach((attr) => {
    if (!$virtual.is(`[${attr.name}]`)) {
      $real.removeAttr(attr.name);
    }
  });

  // Add or update (data-* too: libraries such as Bootstrap read
  // data-bs-target etc. from the attribute, not from jQuery's data cache)
  [...virtualAttrs].forEach((attr) => {
    if ($real.attr(attr.name) !== attr.value) {
      $real.attr(attr.name, attr.value);
    }
  });

  $real.removeData();
  Object.entries($virtual.data()).forEach(([key, value]) => {
    $real.data(key, value);
  });
}

/**
 * LCB (Longest Common Branch) finds matching branches and reserves them!
 *
 * @param oldNodes
 * @param newNodes
 * @param depth
 * @returns {*|*[]}
 */
function lcbDiff(oldNodes, newNodes, depth) {
  newNodes
    .filter((x) => x.depth === depth && !x.op)
    .forEach((newNode) => {
      const oldNode = oldNodes.find((tempOldNode) => {
        return !tempOldNode.op && tempOldNode.id === newNode.id;
      });

      if (oldNode) {
        const keepTreeBranch = (oldNode, newNode) => {
          oldNode.op = { type: "keep", idx: newNode.idx };
          newNode.op = { type: "keep_counterpart", counterpart: oldNode };
          oldNode = oldNode.parent;
          newNode = newNode.parent;
          if (!oldNode || oldNode.op || newNode?.op) {
            return;
          }
          keepTreeBranch(oldNode, newNode);
        };
        keepTreeBranch(oldNode, newNode);
      }
    });
  if (depth > 1) {
    return lcbDiff(oldNodes, newNodes, depth - 1);
  }

  oldNodes.forEach((x, i) => {
    if (!x.op) {
      const idx = (oldNodes[i - 1]?.op.idx ?? -1) + 1;
      x.op = { type: "delete", idx };
    }
  });

  function getRealParent(element) {
    if (!element.parent) {
      return null;
    }
    return element.parent.op.type === "keep_counterpart"
      ? element.parent.op.counterpart
      : element.parent;
  }

  function getBefore(element, idx) {
    const startDepth = element.depth;
    while (idx >= 1 && element.depth >= startDepth) {
      idx -= 1;
      element = newNodes[idx];
      if (element.depth === startDepth) {
        return element.op.type === "keep_counterpart"
          ? element.op.counterpart
          : element;
      }
    }

    return null;
  }

  newNodes.forEach((x, i) => {
    x.getBefore = () => getBefore(x, i);
    x.getRealParent = () => getRealParent(x);

    if (!x.op) {
      const target = x.getRealParent();
      const type = target?.op.type === "insert" ? "insert_ignore" : "insert";
      x.op = { type, target, after: x.getBefore() };
    }
  });

  const tagged = [...oldNodes, ...newNodes];

  return tagged.sort((a, b) => {
    const aVal = a.op?.idx ?? a.idx;
    const bVal = b.op?.idx ?? b.idx;

    return aVal - bVal;
  });
}

/**
 *
 * @param {jquery} $dom
 * @param {AbstractSDC} leafController
 * @param {Object} process - Process object containing the refresh process
 * @return {Promise<void>}
 */

export function refresh($dom, leafController, process = null) {
  if (!leafController) {
    leafController = getController($dom);
  }

  if (!leafController) {
    return Promise.resolve();
  }

  const { refreshProcess, isRunningProcess } = prepareRefreshProcess(
    process,
    leafController,
  );

  $dom ??= leafController.$container;

  return replaceTagElementsInContainer(
    app.tagNames,
    $dom,
    leafController,
    process,
  ).then(() => {
    return reloadMethodHTML(leafController, $dom, refreshProcess).then(() => {
      if (!isRunningProcess) {
        updateEventAndTriggerOnRefresh(refreshProcess);
      }
    });
  });
}
