import {allOff} from "./sdc_events.js";
import {app} from "./sdc_main.js";
import {SdcQuerySet} from "./sdc_model.js";
import {callServer} from "./sdc_server_call.js";
import {
  uuidv4,
  clearErrorsInForm,
  tagNameToCamelCase,
  tagNameToReadableName,
} from "./sdc_utils.js";

export class AbstractSDC {
  constructor() {
    this._uuid = uuidv4();
    this.contentUrl = "";
    this.contentReload = false;
    this.parsedContentUrl = null;
    this.events = [];
    this.load_async = false;
    this._allEvents = null;
    this._autoRedirect = null;
    this._params = {};

    this._urlParams = [];
    this._models = [];

    // ------------------ Old deprecated properties ----------------------
    this._cssUrls = [];
    this.afterShow = () => {
      console.warn("afterShow is deprecated!!");
    };
    // -------------- End old deprecated properties ----------------------

    /**
     *
     * @type {{string: AbstractSDC}}
     */
    this._mixins = {};

    /**
     * @type {string}
     */
    this._tagName = Object.getPrototypeOf(this)._tagName ?? "";

    /**
     * @type {{string:AbstractSDC}}
     */
    this._childController = {};

    /**
     * @type {AbstractSDC}
     */
    this._parentController = null;

    /**
     * @type {boolean}
     */
    this._onLoadDone = false;

    /**
     * @type {jquery}
     */
    this.$container = null;

    /**
     *
     * @type {boolean}
     */
    this._isMixin = false;
  }

  get params() {
    return this._params;
  }

  set params(params) {
    this._params = params;
  }

  /**
   *
   * @param {string} method must be in {}
   * @param {Array} args in arguments of
   *
   */
  _runLifecycle(method, args) {
    if (app.DEBUG && !this._isMixin) {
      console.debug(method, this._tagName);
    }

    let returnPromisses = [];
    if (this._isMixin) {
      return;
    }
    this._isMixin = true;
    for (let mixinKey in this._mixins) {
      let mixin = this._mixins[mixinKey];
      if (typeof mixin[method] === "function") {
        returnPromisses.push(mixin[method].apply(this, args));
      }
    }

    return Promise.all(returnPromisses).then(() => {
      this._isMixin = false;
    });
  }

  /**
   * @deprecated Not called by the runtime since 0.158.7. Read the data-*
   * attributes from ``this.params`` in ``onLoad()`` instead.
   *
   * @return {Promise<*>|*}
   */
  onInit() {
    if (app.DEBUG && !this._isMixin) {
      console.debug(Array.apply(null, arguments), this._tagName);
    }
  }

  set autoRedirect(url){
    this._autoRedirect = url;
  }

  get autoRedirect() {
    return this._autoRedirect;
  }

  get parentController() {
    return this._parentController;
  }

  get childController() {
    return this._childController;
  }

  /**
   * Runs after the HTML fragment is loaded and before child controllers are created.
   *
   * @param {jQuery|null} $html - the loaded fragment, ``null`` without ``contentUrl``.
   * @param {*} [data] - data sent by the server with the fragment (the second value
   * of ``get_content()``, ``{}`` if it returns only HTML); also in ``this.contentData``.
   * @return {Promise<*>|*}
   */
  onLoad() {
    return this._runLifecycle("onLoad", arguments);
  }

  willShow() {
    return this._runLifecycle("willShow", arguments);
  }

  onRefresh() {
    return this._runLifecycle("onRefresh", arguments);
  }

  onRemove() {
    this._runLifecycle("onRemove", arguments);
    return true;
  }

  noOpenModelRequests() {
    return Promise.all(this._models.map((x) => x.noOpenRequests()));
  }

  remove() {
    for (const model of this._models) {
      model.close();
    }
    const { _childController } = this;
    for (let i in _childController) {
      if (Object.hasOwn(_childController, i)) {
        for (let cc of _childController[i]) {
          if (!cc.remove()) {
            return false;
          }
        }
      }
    }

    if (!this.onRemove || this.onRemove()) {
      allOff(this);
      const c_name = tagNameToCamelCase(this._tagName);
      if (this._parentController._childController[c_name]) {
        let arr = this._parentController._childController[c_name];
        for (let i = 0; i < arr.length; i++) {
          if (arr[i] === this) {
            arr.splice(i, 1);
          }
        }
      }

      this.$container.remove();
      return true;
    }

    return false;
  }

  controller_name() {
    return tagNameToReadableName(this._tagName);
  }

  addEvent(event, selector, handler) {
    this.getEvents();
    this._allEvents[event] = this._allEvents[event] || {};
    this._allEvents[event][selector] = handler;
  }

  getEvents() {
    if (this._allEvents) return this._allEvents;
    let allEvents = [];
    allEvents = allEvents.concat(this.events);
    for (let mixinKey in this._mixins) {
      let mixin = this._mixins[mixinKey];
      if (Array.isArray(mixin.events)) {
        allEvents = allEvents.concat(mixin.events);
      }
    }

    // Merge into a new object: the event maps of the controller and its mixins
    // may be shared between instances and must not be changed.
    return (this._allEvents = _.merge({}, ...allEvents));
  }

  post(url, args) {
    return app.post(this, url, args);
  }

  get(url, args) {
    return app.get(this, url, args);
  }

  submitForm(form, url, method) {
    return app.submitFormAndUpdateView(this, form, url, method);
  }

  /**
   * Calls the server method ``methode`` of this controller's view.
   *
   * @param {string} methode
   * @param {object} [args] - keyword arguments of the server method
   * @param {{onProgress?: function, timeout?: number}} [options] - ``onProgress(value)`` for every
   *   ``send_progress`` of the method; ``timeout`` in ms rejects with ``{timeout: true}``.
   * @returns {Promise}
   */
  serverCall(methode, args, options) {
    let re = /sdc_view\/([^/]+)/i;
    let app = this.contentUrl.match(re);
    if (!app || app.length < 2) {
      console.error(
        "To use the serverCall function the contentUrl must contain sdc_view/<app>: " +
        this._tagName,
      );
      return;
    }

    return callServer(
      app[1],
      this._tagName,
      this.parsedContentUrl ?? this.contentUrl,
      methode,
      args,
      options,
    );
  }

  /**
   *
   * @param {string} modelName
   * @param  {object?} modelQuery
   * @returns {SdcQuerySet}
   */
  querySet(modelName, modelQuery = {}) {
    const newQuerySet = new SdcQuerySet(modelName, modelQuery);
    this._models.push(newQuerySet);
    return newQuerySet;
  }

  newModel(modelName, modelQuery = {}) {
    console.warn("newModel is deprecated and will soon be removed. Please use this.querySet(modelName, modelQuery)");
    return this.querySet(modelName, modelQuery);
  }

  /**
   * Adapter to this.$container.find
   * @param {string} domSelector
   */
  find(domSelector) {
    return this.$container.find(domSelector);
  }

  refresh() {
    return app.refresh(this.$container, this);
  }

  reload() {
    return app.reloadController(this);
  }

  reconcile($virtualNode, $realNode = null) {
    return app.reconcile(this, $virtualNode, $realNode);
  }

  submitModelFormDistributor($form, e) {
    if (typeof this._submitModelForm === "function") {
      return this._submitModelForm($form, e);
    }
    if (typeof this.submitModelForm === "function") {
      return this.submitModelForm($form, e);
    }
    return this.defaultSubmitModelForm($form, e);
  }

  iterateAllChildren() {
    const { _childController } = this;
    let res = [];
    for (let i in _childController) {
      if (Object.hasOwn(_childController, i)) {
        for (let cc of _childController[i]) {
          res.push(cc);
          res.push(...cc.iterateAllChildren());
        }
      }
    }
    return res;
  }

  /**
   * Model Form Events
   */
  defaultSubmitModelForm($form, e) {
    if (!this._isMixin) {
      e.stopPropagation();
      e.preventDefault();
      let {model, form_name} = $form.data();
      let data = model.syncForm($form);
      return new Promise((resolve, reject) => {
        let prom;
        if (model.id !== null && model.id >= 0) {
          prom = model.save({formName: form_name, data});
        } else {
          prom = model.create({data});
        }

        prom
          .then((res) => {
            clearErrorsInForm($form);
            // save() resolves with a list of responses, create() with one response.
            const response = Array.isArray(res) ? res[0] : res;
            this.submit_model_form_success &&
            this.submit_model_form_success(response);
            for (const controller of this.iterateAllChildren()) {
              controller.submit_model_form_success &&
              controller.submit_model_form_success(response);
            }

            resolve(res);
          })
          .catch((data) => {
            this.reconcile(
              $(`<div class="container-fluid">${data.html}</div>`),
              $form.find(".container-fluid").first(),
            );
            this.submit_model_form_error &&
            this.submit_model_form_error(data);
            for (const controller of this.iterateAllChildren()) {
              controller.submit_model_form_error &&
              controller.submit_model_form_error(data);
            }

            reject(data);
          });
      });
    }

    return Promise.resolve();
  }
}
