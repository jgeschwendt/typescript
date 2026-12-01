// src/anchor.ts
var percent = 100;
var hundredths = 100;
var share = (offset, size) => Math.round(Math.min(1, Math.max(0, offset / (size || 1))) * percent * hundredths) / hundredths;
var pinOf = (element, clientX, clientY) => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return { x: share(clientX - left, width), y: share(clientY - top, height) };
};
var hundredth = (value) => Math.round(value * hundredths) / hundredths;
var boxOf = (element, { bottom, left, right, top }) => {
  const start = pinOf(element, left, top);
  const end = pinOf(element, right, bottom);
  return { ...start, height: hundredth(end.y - start.y), width: hundredth(end.x - start.x) };
};
var holding = (element, span) => {
  const { bottom, left, right, top } = element.getBoundingClientRect();
  const { parentElement } = element;
  return parentElement && (left > span.left || top > span.top || right < span.right || bottom < span.bottom) ? holding(parentElement, span) : element;
};
var placeOf = (element, { x, y }) => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return {
    left: left + scrollX + width * x / percent,
    top: top + scrollY + height * y / percent
  };
};
var resolve = (selector, root = document) => {
  const find = () => root.querySelector(selector) ?? undefined;
  try {
    return find();
  } catch {
    return;
  }
};
var unique = (selector, root = document) => root.querySelectorAll(selector).length === 1;
var nthOfType = (element) => {
  const siblings = [...element.parentElement?.children ?? [element]].filter((sibling) => sibling.localName === element.localName);
  return `${element.localName}:nth-of-type(${siblings.indexOf(element) + 1})`;
};
var grow = (node, path, scope) => {
  if (!node) {
    return path;
  }
  const join = (part) => path ? `${part} > ${path}` : part;
  const strict = join(nthOfType(node));
  const parts = [...node.id ? [`#${CSS.escape(node.id)}`] : [], node.localName].map((part) => join(part));
  return [...parts, strict].find((selector) => unique(selector, scope)) ?? grow(node.parentElement, strict, scope);
};
var selectorFor = (element) => grow(element, "", element.ownerDocument);
var visible = (element) => element.checkVisibility({ visibilityProperty: true });
var headings = "h1, h2, h3, h4, h5, h6";
var visuals = "canvas, figure, img, picture, svg, table, video";
var spoken = /^(?<tag>\S+) "(?<label>.*?)"(?: · under "(?<title>.*)")?$/u;
var flat = (node) => (node.textContent ?? "").trim().replaceAll(/\s+/gu, " ");
var level = (heading) => Number(heading.localName.slice(1));
var sectionOf = (heading, all) => {
  const after = all.slice(all.indexOf(heading) + 1).filter((element) => !heading.contains(element));
  const end = after.findIndex((element) => element.matches(headings) && level(element) <= level(heading));
  return end === -1 ? after : after.slice(0, end);
};
var nearest = (context, root = document) => {
  const { label = "", tag = "", title } = spoken.exec(context)?.groups ?? {};
  const all = [...root.querySelectorAll("*")];
  const named = all.find((element) => label !== "" && element.localName === tag && [element.getAttribute("alt"), element.getAttribute("aria-label"), flat(element)].some((text) => text?.startsWith(label) === true));
  const heading = all.find((element) => element.matches(headings) && flat(element) === title);
  const section = heading ? sectionOf(heading, all) : [];
  return named ?? (heading && (section.find((element) => element.matches(visuals) && visible(element)) ?? section[0] ?? heading));
};
// ../../node_modules/.bun/xstate@5.33.4/node_modules/xstate/dist/xstate-dev.development.esm.js
function getGlobal() {
  if (typeof globalThis !== "undefined") {
    return globalThis;
  }
  if (typeof self !== "undefined") {
    return self;
  }
  if (typeof window !== "undefined") {
    return window;
  }
  if (typeof global !== "undefined") {
    return global;
  }
  {
    console.warn("XState could not find a global object in this environment. Please let the maintainers know and raise an issue here: https://github.com/statelyai/xstate/issues");
  }
}
function getDevTools() {
  const w = getGlobal();
  if (w.__xstate__) {
    return w.__xstate__;
  }
  return;
}
var devToolsAdapter = (service) => {
  if (typeof window === "undefined") {
    return;
  }
  const devTools = getDevTools();
  if (devTools) {
    devTools.register(service);
  }
};

// ../../node_modules/.bun/xstate@5.33.4/node_modules/xstate/dist/raise-991ac3b2.development.esm.js
class Mailbox {
  constructor(_process) {
    this._process = _process;
    this._active = false;
    this._current = null;
    this._last = null;
  }
  start() {
    this._active = true;
    this.flush();
  }
  clear() {
    if (this._current) {
      this._current.next = null;
      this._last = this._current;
    }
  }
  enqueue(event) {
    const enqueued = {
      value: event,
      next: null
    };
    if (this._current) {
      this._last.next = enqueued;
      this._last = enqueued;
      return;
    }
    this._current = enqueued;
    this._last = enqueued;
    if (this._active) {
      this.flush();
    }
  }
  flush() {
    while (this._current) {
      const consumed = this._current;
      this._process(consumed.value);
      this._current = consumed.next;
    }
    this._last = null;
  }
}
var STATE_DELIMITER = ".";
var TARGETLESS_KEY = "";
var NULL_EVENT = "";
var STATE_IDENTIFIER = "#";
var WILDCARD = "*";
var XSTATE_INIT = "xstate.init";
var XSTATE_ERROR = "xstate.error";
var XSTATE_STOP = "xstate.stop";
function createAfterEvent(delayRef, id) {
  return {
    type: `xstate.after.${delayRef}.${id}`
  };
}
function createDoneStateEvent(id, output) {
  return {
    type: `xstate.done.state.${id}`,
    output
  };
}
function createDoneActorEvent(invokeId, output) {
  return {
    type: `xstate.done.actor.${invokeId}`,
    output,
    actorId: invokeId
  };
}
function createErrorActorEvent(id, error) {
  return {
    type: `xstate.error.actor.${id}`,
    error,
    actorId: id
  };
}
function createInitEvent(input) {
  return {
    type: XSTATE_INIT,
    input
  };
}
function reportUnhandledError(err) {
  setTimeout(() => {
    throw err;
  });
}
var symbolObservable = (() => typeof Symbol === "function" && Symbol.observable || "@@observable")();
function matchesState(parentStateId, childStateId) {
  const parentStateValue = toStateValue(parentStateId);
  const childStateValue = toStateValue(childStateId);
  if (typeof childStateValue === "string") {
    if (typeof parentStateValue === "string") {
      return childStateValue === parentStateValue;
    }
    return false;
  }
  if (typeof parentStateValue === "string") {
    return parentStateValue in childStateValue;
  }
  return Object.keys(parentStateValue).every((key) => {
    if (!(key in childStateValue)) {
      return false;
    }
    return matchesState(parentStateValue[key], childStateValue[key]);
  });
}
function toStatePath(stateId) {
  if (isArray(stateId)) {
    return stateId;
  }
  const result = [];
  let segment = "";
  for (let i = 0;i < stateId.length; i++) {
    const char = stateId.charCodeAt(i);
    switch (char) {
      case 92:
        segment += stateId[i + 1];
        i++;
        continue;
      case 46:
        result.push(segment);
        segment = "";
        continue;
    }
    segment += stateId[i];
  }
  result.push(segment);
  return result;
}
function toStateValue(stateValue) {
  if (isMachineSnapshot(stateValue)) {
    return stateValue.value;
  }
  if (typeof stateValue !== "string") {
    return stateValue;
  }
  const statePath = toStatePath(stateValue);
  return pathToStateValue(statePath);
}
function pathToStateValue(statePath) {
  if (statePath.length === 1) {
    return statePath[0];
  }
  const value = {};
  let marker = value;
  for (let i = 0;i < statePath.length - 1; i++) {
    if (i === statePath.length - 2) {
      marker[statePath[i]] = statePath[i + 1];
    } else {
      const previous = marker;
      marker = {};
      previous[statePath[i]] = marker;
    }
  }
  return value;
}
function mapValues(collection, iteratee) {
  const result = {};
  const collectionKeys = Object.keys(collection);
  for (let i = 0;i < collectionKeys.length; i++) {
    const key = collectionKeys[i];
    result[key] = iteratee(collection[key], key, collection, i);
  }
  return result;
}
function toArrayStrict(value) {
  if (isArray(value)) {
    return value;
  }
  return [value];
}
function toArray(value) {
  if (value === undefined) {
    return [];
  }
  return toArrayStrict(value);
}
function resolveOutput(mapper, context, event, self2) {
  if (typeof mapper === "function") {
    return mapper({
      context,
      event,
      self: self2
    });
  }
  if (!!mapper && typeof mapper === "object" && Object.values(mapper).some((val) => typeof val === "function")) {
    console.warn(`Dynamically mapping values to individual properties is deprecated. Use a single function that returns the mapped object instead.
Found object containing properties whose values are possibly mapping functions: ${Object.entries(mapper).filter(([, value]) => typeof value === "function").map(([key, value]) => `
 - ${key}: ${value.toString().replace(/\n\s*/g, "")}`).join("")}`);
  }
  return mapper;
}
function isArray(value) {
  return Array.isArray(value);
}
function isErrorActorEvent(event) {
  return event.type.startsWith("xstate.error.actor");
}
function toTransitionConfigArray(configLike) {
  return toArrayStrict(configLike).map((transitionLike) => {
    if (typeof transitionLike === "undefined" || typeof transitionLike === "string") {
      return {
        target: transitionLike
      };
    }
    return transitionLike;
  });
}
function normalizeTarget(target) {
  if (target === undefined || target === TARGETLESS_KEY) {
    return;
  }
  return toArray(target);
}
function toObserver(nextHandler, errorHandler, completionHandler) {
  const isObserver = typeof nextHandler === "object";
  const self2 = isObserver ? nextHandler : undefined;
  return {
    next: (isObserver ? nextHandler.next : nextHandler)?.bind(self2),
    error: (isObserver ? nextHandler.error : errorHandler)?.bind(self2),
    complete: (isObserver ? nextHandler.complete : completionHandler)?.bind(self2)
  };
}
function createInvokeId(stateNodeId, index) {
  return `${index}.${stateNodeId}`;
}
function resolveReferencedActor(machine, src) {
  const match = src.match(/^xstate\.invoke\.(\d+)\.(.*)/);
  if (!match) {
    return machine.implementations.actors[src];
  }
  const [, indexStr, nodeId] = match;
  const node = machine.getStateNodeById(nodeId);
  const invokeConfig = node.config.invoke;
  return (Array.isArray(invokeConfig) ? invokeConfig[indexStr] : invokeConfig).src;
}
function matchesEventDescriptor(eventType, descriptor) {
  if (descriptor === eventType) {
    return true;
  }
  if (descriptor === WILDCARD) {
    return true;
  }
  if (!descriptor.endsWith(".*")) {
    return false;
  }
  if (/.*\*.+/.test(descriptor)) {
    console.warn(`Wildcards can only be the last token of an event descriptor (e.g., "event.*") or the entire event descriptor ("*"). Check the "${descriptor}" event.`);
  }
  const partialEventTokens = descriptor.split(".");
  const eventTokens = eventType.split(".");
  for (let tokenIndex = 0;tokenIndex < partialEventTokens.length; tokenIndex++) {
    const partialEventToken = partialEventTokens[tokenIndex];
    const eventToken = eventTokens[tokenIndex];
    if (partialEventToken === "*") {
      const isLastToken = tokenIndex === partialEventTokens.length - 1;
      if (!isLastToken) {
        console.warn(`Infix wildcards in transition events are not allowed. Check the "${descriptor}" transition.`);
      }
      return isLastToken;
    }
    if (partialEventToken !== eventToken) {
      return false;
    }
  }
  return true;
}
function createScheduledEventId(actorRef, id) {
  return `${actorRef.sessionId}.${id}`;
}
var idCounter = 0;
function createSystem(rootActor, options) {
  const children = new Map;
  const keyedActors = new Map;
  const reverseKeyedActors = new WeakMap;
  const inspectionObservers = new Set;
  const timerMap = {};
  const {
    clock,
    logger
  } = options;
  const scheduler = {
    schedule: (source, target, event, delay, id = Math.random().toString(36).slice(2)) => {
      const scheduledEvent = {
        source,
        target,
        event,
        delay,
        id,
        startedAt: Date.now()
      };
      const scheduledEventId = createScheduledEventId(source, id);
      system._snapshot._scheduledEvents[scheduledEventId] = scheduledEvent;
      const timeout = clock.setTimeout(() => {
        delete timerMap[scheduledEventId];
        delete system._snapshot._scheduledEvents[scheduledEventId];
        system._relay(source, target, event);
      }, delay);
      timerMap[scheduledEventId] = timeout;
    },
    cancel: (source, id) => {
      const scheduledEventId = createScheduledEventId(source, id);
      const timeout = timerMap[scheduledEventId];
      delete timerMap[scheduledEventId];
      delete system._snapshot._scheduledEvents[scheduledEventId];
      if (timeout !== undefined) {
        clock.clearTimeout(timeout);
      }
    },
    cancelAll: (actorRef) => {
      for (const scheduledEventId in system._snapshot._scheduledEvents) {
        const scheduledEvent = system._snapshot._scheduledEvents[scheduledEventId];
        if (scheduledEvent.source === actorRef) {
          scheduler.cancel(actorRef, scheduledEvent.id);
        }
      }
    }
  };
  const sendInspectionEvent = (event) => {
    if (!inspectionObservers.size) {
      return;
    }
    const resolvedInspectionEvent = {
      ...event,
      rootId: rootActor.sessionId
    };
    inspectionObservers.forEach((observer) => observer.next?.(resolvedInspectionEvent));
  };
  const system = {
    _snapshot: {
      _scheduledEvents: (options?.snapshot && options.snapshot.scheduler) ?? {}
    },
    _bookId: () => `x:${idCounter++}`,
    _register: (sessionId, actorRef) => {
      children.set(sessionId, actorRef);
      return sessionId;
    },
    _unregister: (actorRef) => {
      children.delete(actorRef.sessionId);
      const systemId = reverseKeyedActors.get(actorRef);
      if (systemId !== undefined) {
        keyedActors.delete(systemId);
        reverseKeyedActors.delete(actorRef);
      }
    },
    get: (systemId) => {
      return keyedActors.get(systemId);
    },
    getAll: () => {
      return Object.fromEntries(keyedActors.entries());
    },
    _set: (systemId, actorRef) => {
      const existing = keyedActors.get(systemId);
      if (existing && existing !== actorRef) {
        throw new Error(`Actor with system ID '${systemId}' already exists.`);
      }
      keyedActors.set(systemId, actorRef);
      reverseKeyedActors.set(actorRef, systemId);
    },
    inspect: (observerOrFn) => {
      const observer = toObserver(observerOrFn);
      inspectionObservers.add(observer);
      return {
        unsubscribe() {
          inspectionObservers.delete(observer);
        }
      };
    },
    _sendInspectionEvent: sendInspectionEvent,
    _relay: (source, target, event) => {
      system._sendInspectionEvent({
        type: "@xstate.event",
        sourceRef: source,
        actorRef: target,
        event
      });
      target._send(event);
    },
    scheduler,
    getSnapshot: () => {
      return {
        _scheduledEvents: {
          ...system._snapshot._scheduledEvents
        }
      };
    },
    start: () => {
      const scheduledEvents = system._snapshot._scheduledEvents;
      system._snapshot._scheduledEvents = {};
      for (const scheduledId in scheduledEvents) {
        const {
          source,
          target,
          event,
          delay,
          id
        } = scheduledEvents[scheduledId];
        scheduler.schedule(source, target, event, delay, id);
      }
    },
    _clock: clock,
    _logger: logger
  };
  return system;
}
var executingCustomAction = false;
var $$ACTOR_TYPE = 1;
var ProcessingStatus = /* @__PURE__ */ function(ProcessingStatus) {
  ProcessingStatus[ProcessingStatus["NotStarted"] = 0] = "NotStarted";
  ProcessingStatus[ProcessingStatus["Running"] = 1] = "Running";
  ProcessingStatus[ProcessingStatus["Stopped"] = 2] = "Stopped";
  return ProcessingStatus;
}({});
var defaultOptions = {
  clock: {
    setTimeout: (fn, ms) => {
      return setTimeout(fn, ms);
    },
    clearTimeout: (id) => {
      return clearTimeout(id);
    }
  },
  logger: console.log.bind(console),
  devTools: false
};

class Actor {
  constructor(logic, options) {
    this.logic = logic;
    this._snapshot = undefined;
    this.clock = undefined;
    this.options = undefined;
    this.id = undefined;
    this.mailbox = new Mailbox(this._process.bind(this));
    this.observers = new Set;
    this.eventListeners = new Map;
    this.logger = undefined;
    this._processingStatus = ProcessingStatus.NotStarted;
    this._parent = undefined;
    this._syncSnapshot = undefined;
    this.ref = undefined;
    this._actorScope = undefined;
    this.systemId = undefined;
    this.sessionId = undefined;
    this.system = undefined;
    this._doneEvent = undefined;
    this.src = undefined;
    this._deferred = [];
    const resolvedOptions = {
      ...defaultOptions,
      ...options
    };
    const {
      clock,
      logger,
      parent,
      syncSnapshot,
      id,
      systemId,
      inspect
    } = resolvedOptions;
    this.system = parent ? parent.system : createSystem(this, {
      clock,
      logger
    });
    if (inspect && !parent) {
      this.system.inspect(toObserver(inspect));
    }
    this.sessionId = this.system._bookId();
    this.id = id ?? this.sessionId;
    this.logger = options?.logger ?? this.system._logger;
    this.clock = options?.clock ?? this.system._clock;
    this._parent = parent;
    this._syncSnapshot = syncSnapshot;
    this.options = resolvedOptions;
    this.src = resolvedOptions.src ?? logic;
    this.ref = this;
    this._actorScope = {
      self: this,
      id: this.id,
      sessionId: this.sessionId,
      logger: this.logger,
      defer: (fn) => {
        this._deferred.push(fn);
      },
      system: this.system,
      stopChild: (child) => {
        if (child._parent !== this) {
          throw new Error(`Cannot stop child actor ${child.id} of ${this.id} because it is not a child`);
        }
        child._stop();
      },
      emit: (emittedEvent) => {
        const listeners = this.eventListeners.get(emittedEvent.type);
        const wildcardListener = this.eventListeners.get("*");
        if (!listeners && !wildcardListener) {
          return;
        }
        const allListeners = [...listeners ? listeners.values() : [], ...wildcardListener ? wildcardListener.values() : []];
        for (const handler of allListeners) {
          try {
            handler(emittedEvent);
          } catch (err) {
            reportUnhandledError(err);
          }
        }
      },
      actionExecutor: (action) => {
        const exec = () => {
          this._actorScope.system._sendInspectionEvent({
            type: "@xstate.action",
            actorRef: this,
            action: {
              type: action.type,
              params: action.params
            }
          });
          if (!action.exec) {
            return;
          }
          const saveExecutingCustomAction = executingCustomAction;
          try {
            executingCustomAction = true;
            action.exec(action.info, action.params);
          } finally {
            executingCustomAction = saveExecutingCustomAction;
          }
        };
        if (this._processingStatus === ProcessingStatus.Running) {
          exec();
        } else {
          this._deferred.push(exec);
        }
      }
    };
    this.send = this.send.bind(this);
    this.system._sendInspectionEvent({
      type: "@xstate.actor",
      actorRef: this
    });
    if (systemId) {
      this.systemId = systemId;
      this.system._set(systemId, this);
    }
    this._initState(options?.snapshot ?? options?.state);
    if (systemId && this._snapshot.status !== "active") {
      this.system._unregister(this);
    }
  }
  _initState(persistedState) {
    try {
      this._snapshot = persistedState ? this.logic.restoreSnapshot ? this.logic.restoreSnapshot(persistedState, this._actorScope) : persistedState : this.logic.getInitialSnapshot(this._actorScope, this.options?.input);
    } catch (err) {
      this._snapshot = {
        status: "error",
        output: undefined,
        error: err
      };
    }
  }
  update(snapshot, event) {
    this._snapshot = snapshot;
    let deferredFn;
    while (deferredFn = this._deferred.shift()) {
      try {
        deferredFn();
      } catch (err) {
        this._deferred.length = 0;
        this._snapshot = {
          ...snapshot,
          status: "error",
          error: err
        };
      }
    }
    switch (this._snapshot.status) {
      case "active":
        for (const observer of this.observers) {
          try {
            observer.next?.(snapshot);
          } catch (err) {
            reportUnhandledError(err);
          }
        }
        break;
      case "done":
        for (const observer of this.observers) {
          try {
            observer.next?.(snapshot);
          } catch (err) {
            reportUnhandledError(err);
          }
        }
        this._stopProcedure();
        this._complete();
        this._doneEvent = createDoneActorEvent(this.id, this._snapshot.output);
        if (this._parent) {
          this.system._relay(this, this._parent, this._doneEvent);
        }
        break;
      case "error":
        this._error(this._snapshot.error);
        break;
    }
    this.system._sendInspectionEvent({
      type: "@xstate.snapshot",
      actorRef: this,
      event,
      snapshot
    });
  }
  subscribe(nextListenerOrObserver, errorListener, completeListener) {
    const observer = toObserver(nextListenerOrObserver, errorListener, completeListener);
    if (this._processingStatus !== ProcessingStatus.Stopped) {
      this.observers.add(observer);
    } else {
      switch (this._snapshot.status) {
        case "done":
          try {
            observer.complete?.();
          } catch (err) {
            reportUnhandledError(err);
          }
          break;
        case "error": {
          const err = this._snapshot.error;
          if (!observer.error) {
            reportUnhandledError(err);
          } else {
            try {
              observer.error(err);
            } catch (err) {
              reportUnhandledError(err);
            }
          }
          break;
        }
      }
    }
    return {
      unsubscribe: () => {
        this.observers.delete(observer);
      }
    };
  }
  on(type, handler) {
    let listeners = this.eventListeners.get(type);
    if (!listeners) {
      listeners = new Set;
      this.eventListeners.set(type, listeners);
    }
    const wrappedHandler = handler.bind(undefined);
    listeners.add(wrappedHandler);
    return {
      unsubscribe: () => {
        listeners.delete(wrappedHandler);
      }
    };
  }
  select(selector, equalityFn = Object.is) {
    return {
      subscribe: (observerOrFn) => {
        const observer = toObserver(observerOrFn);
        const snapshot = this.getSnapshot();
        let previousSelected = selector(snapshot);
        return this.subscribe((snapshot) => {
          const nextSelected = selector(snapshot);
          if (!equalityFn(previousSelected, nextSelected)) {
            previousSelected = nextSelected;
            observer.next?.(nextSelected);
          }
        });
      },
      get: () => selector(this.getSnapshot())
    };
  }
  start() {
    if (this._processingStatus === ProcessingStatus.Running) {
      return this;
    }
    if (this._syncSnapshot) {
      this.subscribe({
        next: (snapshot) => {
          if (snapshot.status === "active") {
            this.system._relay(this, this._parent, {
              type: `xstate.snapshot.${this.id}`,
              snapshot
            });
          }
        },
        error: () => {}
      });
    }
    this.system._register(this.sessionId, this);
    if (this.systemId) {
      this.system._set(this.systemId, this);
    }
    this._processingStatus = ProcessingStatus.Running;
    const initEvent = createInitEvent(this.options.input);
    this.system._sendInspectionEvent({
      type: "@xstate.event",
      sourceRef: this._parent,
      actorRef: this,
      event: initEvent
    });
    const status = this._snapshot.status;
    switch (status) {
      case "done":
        this.update(this._snapshot, initEvent);
        return this;
      case "error":
        this._error(this._snapshot.error);
        return this;
    }
    if (!this._parent) {
      this.system.start();
    }
    if (this.logic.start) {
      try {
        this.logic.start(this._snapshot, this._actorScope);
      } catch (err) {
        this._snapshot = {
          ...this._snapshot,
          status: "error",
          error: err
        };
        this._error(err);
        return this;
      }
    }
    this.update(this._snapshot, initEvent);
    if (this.options.devTools) {
      this.attachDevTools();
    }
    this.mailbox.start();
    return this;
  }
  _process(event) {
    let nextState;
    let caughtError;
    try {
      nextState = this.logic.transition(this._snapshot, event, this._actorScope);
    } catch (err) {
      caughtError = {
        err
      };
    }
    if (caughtError) {
      const {
        err
      } = caughtError;
      this._snapshot = {
        ...this._snapshot,
        status: "error",
        error: err
      };
      this._error(err);
      return;
    }
    this.update(nextState, event);
    if (event.type === XSTATE_STOP) {
      this._stopProcedure();
      this._complete();
    }
  }
  _stop() {
    if (this._processingStatus === ProcessingStatus.Stopped) {
      return this;
    }
    this.mailbox.clear();
    if (this._processingStatus === ProcessingStatus.NotStarted) {
      this._processingStatus = ProcessingStatus.Stopped;
      return this;
    }
    this.mailbox.enqueue({
      type: XSTATE_STOP
    });
    return this;
  }
  stop() {
    if (this._parent) {
      throw new Error("A non-root actor cannot be stopped directly.");
    }
    return this._stop();
  }
  _complete() {
    for (const observer of this.observers) {
      try {
        observer.complete?.();
      } catch (err) {
        reportUnhandledError(err);
      }
    }
    this.observers.clear();
    this.eventListeners.clear();
  }
  _reportError(err) {
    if (!this.observers.size) {
      if (!this._parent) {
        reportUnhandledError(err);
      }
      this.eventListeners.clear();
      return;
    }
    let reportError = false;
    for (const observer of this.observers) {
      const errorListener = observer.error;
      reportError ||= !errorListener;
      try {
        errorListener?.(err);
      } catch (err2) {
        reportUnhandledError(err2);
      }
    }
    this.observers.clear();
    this.eventListeners.clear();
    if (reportError) {
      reportUnhandledError(err);
    }
  }
  _error(err) {
    this._stopProcedure();
    this._reportError(err);
    if (this._parent) {
      this.system._relay(this, this._parent, createErrorActorEvent(this.id, err));
    }
  }
  _stopProcedure() {
    if (this._processingStatus !== ProcessingStatus.Running) {
      return this;
    }
    this.system.scheduler.cancelAll(this);
    this.mailbox.clear();
    this.mailbox = new Mailbox(this._process.bind(this));
    this._processingStatus = ProcessingStatus.Stopped;
    this.system._unregister(this);
    return this;
  }
  _send(event) {
    if (this._processingStatus === ProcessingStatus.Stopped) {
      {
        let eventString;
        try {
          eventString = JSON.stringify(event);
        } catch {
          eventString = String(event);
        }
        console.warn(`Event "${event.type}" was sent to stopped actor "${this.id} (${this.sessionId})". This actor has already reached its final state, and will not transition.
Event: ${eventString}`);
      }
      return;
    }
    this.mailbox.enqueue(event);
  }
  send(event) {
    if (typeof event === "string") {
      throw new Error(`Only event objects may be sent to actors; use .send({ type: "${event}" }) instead`);
    }
    this.system._relay(undefined, this, event);
  }
  attachDevTools() {
    const {
      devTools
    } = this.options;
    if (devTools) {
      const resolvedDevToolsAdapter = typeof devTools === "function" ? devTools : devToolsAdapter;
      resolvedDevToolsAdapter(this);
    }
  }
  toJSON() {
    return {
      xstate$$type: $$ACTOR_TYPE,
      id: this.id
    };
  }
  getPersistedSnapshot(options) {
    return this.logic.getPersistedSnapshot(this._snapshot, options);
  }
  [symbolObservable]() {
    return this;
  }
  getSnapshot() {
    if (!this._snapshot) {
      throw new Error(`Snapshot can't be read while the actor initializes itself`);
    }
    return this._snapshot;
  }
}
function createActor(logic, ...[options]) {
  return new Actor(logic, options);
}
function resolveCancel(_, snapshot, actionArgs, actionParams, {
  sendId
}) {
  const resolvedSendId = typeof sendId === "function" ? sendId(actionArgs, actionParams) : sendId;
  return [snapshot, {
    sendId: resolvedSendId
  }, undefined];
}
function executeCancel(actorScope, params) {
  actorScope.defer(() => {
    actorScope.system.scheduler.cancel(actorScope.self, params.sendId);
  });
}
function cancel(sendId) {
  function cancel(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  cancel.type = "xstate.cancel";
  cancel.sendId = sendId;
  cancel.resolve = resolveCancel;
  cancel.execute = executeCancel;
  return cancel;
}
function resolveSpawn(actorScope, snapshot, actionArgs, _actionParams, {
  id,
  systemId,
  src,
  input,
  syncSnapshot
}) {
  const logic = typeof src === "string" ? resolveReferencedActor(snapshot.machine, src) : src;
  const resolvedId = typeof id === "function" ? id(actionArgs) : id;
  let actorRef;
  let resolvedInput = undefined;
  if (logic) {
    resolvedInput = typeof input === "function" ? input({
      context: snapshot.context,
      event: actionArgs.event,
      self: actorScope.self
    }) : input;
    actorRef = createActor(logic, {
      id: resolvedId,
      src,
      parent: actorScope.self,
      syncSnapshot,
      systemId,
      input: resolvedInput
    });
  }
  if (!actorRef) {
    console.warn(`Actor type '${src}' not found in machine '${actorScope.id}'.`);
  }
  return [cloneMachineSnapshot(snapshot, {
    children: {
      ...snapshot.children,
      [resolvedId]: actorRef
    }
  }), {
    id,
    systemId,
    actorRef,
    src,
    input: resolvedInput
  }, undefined];
}
function executeSpawn(actorScope, {
  actorRef
}) {
  if (!actorRef) {
    return;
  }
  actorScope.defer(() => {
    if (actorRef._processingStatus === ProcessingStatus.Stopped) {
      return;
    }
    actorRef.start();
  });
}
function spawnChild(...[src, {
  id,
  systemId,
  input,
  syncSnapshot = false
} = {}]) {
  function spawnChild(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  spawnChild.type = "xstate.spawnChild";
  spawnChild.id = id;
  spawnChild.systemId = systemId;
  spawnChild.src = src;
  spawnChild.input = input;
  spawnChild.syncSnapshot = syncSnapshot;
  spawnChild.resolve = resolveSpawn;
  spawnChild.execute = executeSpawn;
  return spawnChild;
}
function resolveStop(_, snapshot, args, actionParams, {
  actorRef
}) {
  const actorRefOrString = typeof actorRef === "function" ? actorRef(args, actionParams) : actorRef;
  const resolvedActorRef = typeof actorRefOrString === "string" ? snapshot.children[actorRefOrString] : actorRefOrString;
  let children = snapshot.children;
  if (resolvedActorRef) {
    children = {
      ...children
    };
    delete children[resolvedActorRef.id];
  }
  return [cloneMachineSnapshot(snapshot, {
    children
  }), resolvedActorRef, undefined];
}
function unregisterRecursively(actorScope, actorRef) {
  const snapshot = actorRef.getSnapshot();
  if (snapshot && "children" in snapshot) {
    for (const child of Object.values(snapshot.children)) {
      unregisterRecursively(actorScope, child);
    }
  }
  actorScope.system._unregister(actorRef);
}
function executeStop(actorScope, actorRef) {
  if (!actorRef) {
    return;
  }
  unregisterRecursively(actorScope, actorRef);
  if (actorRef._processingStatus !== ProcessingStatus.Running) {
    actorScope.stopChild(actorRef);
    return;
  }
  actorScope.defer(() => {
    actorScope.stopChild(actorRef);
  });
}
function stopChild(actorRef) {
  function stop(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  stop.type = "xstate.stopChild";
  stop.actorRef = actorRef;
  stop.resolve = resolveStop;
  stop.execute = executeStop;
  return stop;
}
function checkAnd(snapshot, {
  context,
  event
}, {
  guards
}) {
  return guards.every((guard) => evaluateGuard(guard, context, event, snapshot));
}
function and(guards) {
  function and(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  and.check = checkAnd;
  and.guards = guards;
  return and;
}
function evaluateGuard(guard, context, event, snapshot) {
  const {
    machine
  } = snapshot;
  const isInline = typeof guard === "function";
  const resolved = isInline ? guard : machine.implementations.guards[typeof guard === "string" ? guard : guard.type];
  if (!isInline && !resolved) {
    throw new Error(`Guard '${typeof guard === "string" ? guard : guard.type}' is not implemented.'.`);
  }
  if (typeof resolved !== "function") {
    return evaluateGuard(resolved, context, event, snapshot);
  }
  const guardArgs = {
    context,
    event
  };
  const guardParams = isInline || typeof guard === "string" ? undefined : ("params" in guard) ? typeof guard.params === "function" ? guard.params({
    context,
    event
  }) : guard.params : undefined;
  if (!("check" in resolved)) {
    return resolved(guardArgs, guardParams);
  }
  const builtinGuard = resolved;
  return builtinGuard.check(snapshot, guardArgs, resolved);
}
function isAtomicStateNode(stateNode) {
  return stateNode.type === "atomic" || stateNode.type === "final";
}
function getChildren(stateNode) {
  return Object.values(stateNode.states).filter((sn) => sn.type !== "history");
}
function getProperAncestors(stateNode, toStateNode) {
  const ancestors = [];
  if (toStateNode === stateNode) {
    return ancestors;
  }
  let m = stateNode.parent;
  while (m && m !== toStateNode) {
    ancestors.push(m);
    m = m.parent;
  }
  return ancestors;
}
function getAllStateNodes(stateNodes) {
  const nodeSet = new Set(stateNodes);
  const adjList = getAdjList(nodeSet);
  for (const s of nodeSet) {
    if (s.type === "compound" && (!adjList.get(s) || !adjList.get(s).length)) {
      getInitialStateNodesWithTheirAncestors(s).forEach((sn) => nodeSet.add(sn));
    } else {
      if (s.type === "parallel") {
        for (const child of getChildren(s)) {
          if (child.type === "history") {
            continue;
          }
          if (!nodeSet.has(child)) {
            const initialStates = getInitialStateNodesWithTheirAncestors(child);
            for (const initialStateNode of initialStates) {
              nodeSet.add(initialStateNode);
            }
          }
        }
      }
    }
  }
  for (const s of nodeSet) {
    let m = s.parent;
    while (m) {
      nodeSet.add(m);
      m = m.parent;
    }
  }
  return nodeSet;
}
function getValueFromAdj(baseNode, adjList) {
  const childStateNodes = adjList.get(baseNode);
  if (!childStateNodes) {
    return {};
  }
  if (baseNode.type === "compound") {
    const childStateNode = childStateNodes[0];
    if (childStateNode) {
      if (isAtomicStateNode(childStateNode)) {
        return childStateNode.key;
      }
    } else {
      return {};
    }
  }
  const stateValue = {};
  for (const childStateNode of childStateNodes) {
    stateValue[childStateNode.key] = getValueFromAdj(childStateNode, adjList);
  }
  return stateValue;
}
function getAdjList(stateNodes) {
  const adjList = new Map;
  for (const s of stateNodes) {
    if (!adjList.has(s)) {
      adjList.set(s, []);
    }
    if (s.parent) {
      if (!adjList.has(s.parent)) {
        adjList.set(s.parent, []);
      }
      adjList.get(s.parent).push(s);
    }
  }
  return adjList;
}
function getStateValue(rootNode, stateNodes) {
  const config = getAllStateNodes(stateNodes);
  return getValueFromAdj(rootNode, getAdjList(config));
}
function isInFinalState(stateNodeSet, stateNode) {
  if (stateNode.type === "compound") {
    return getChildren(stateNode).some((s) => s.type === "final" && stateNodeSet.has(s));
  }
  if (stateNode.type === "parallel") {
    return getChildren(stateNode).every((sn) => isInFinalState(stateNodeSet, sn));
  }
  return stateNode.type === "final";
}
var isStateId = (str) => str[0] === STATE_IDENTIFIER;
function getCandidates(stateNode, receivedEventType) {
  const exactMatch = stateNode.transitions.get(receivedEventType);
  const wildcardCandidates = [...stateNode.transitions.keys()].filter((eventDescriptor) => eventDescriptor !== receivedEventType && matchesEventDescriptor(receivedEventType, eventDescriptor)).sort((a, b) => b.length - a.length).flatMap((key) => stateNode.transitions.get(key));
  return exactMatch ? [...exactMatch, ...wildcardCandidates] : wildcardCandidates;
}
function getDelayedTransitions(stateNode) {
  const afterConfig = stateNode.config.after;
  if (!afterConfig) {
    return [];
  }
  const mutateEntryExit = (delay) => {
    const afterEvent = createAfterEvent(delay, stateNode.id);
    const eventType = afterEvent.type;
    stateNode.entry.push(raise(afterEvent, {
      id: eventType,
      delay
    }));
    stateNode.exit.push(cancel(eventType));
    return eventType;
  };
  const delayedTransitions = Object.keys(afterConfig).flatMap((delay) => {
    const configTransition = afterConfig[delay];
    const resolvedTransition = typeof configTransition === "string" ? {
      target: configTransition
    } : configTransition;
    const resolvedDelay = Number.isNaN(+delay) ? delay : +delay;
    const eventType = mutateEntryExit(resolvedDelay);
    return toArray(resolvedTransition).map((transition) => ({
      ...transition,
      event: eventType,
      delay: resolvedDelay
    }));
  });
  return delayedTransitions.map((delayedTransition) => {
    const {
      delay
    } = delayedTransition;
    return {
      ...formatTransition(stateNode, delayedTransition.event, delayedTransition),
      delay
    };
  });
}
function formatTransition(stateNode, descriptor, transitionConfig) {
  const normalizedTarget = normalizeTarget(transitionConfig.target);
  const reenter = transitionConfig.reenter ?? false;
  const target = resolveTarget(stateNode, normalizedTarget);
  if (transitionConfig.cond) {
    throw new Error(`State "${stateNode.id}" has declared \`cond\` for one of its transitions. This property has been renamed to \`guard\`. Please update your code.`);
  }
  const transition = {
    ...transitionConfig,
    actions: toArray(transitionConfig.actions),
    guard: transitionConfig.guard,
    target,
    source: stateNode,
    reenter,
    eventType: descriptor,
    toJSON: () => ({
      ...transition,
      source: `#${stateNode.id}`,
      target: target ? target.map((t) => `#${t.id}`) : undefined
    })
  };
  return transition;
}
function formatTransitions(stateNode) {
  const transitions = new Map;
  if (stateNode.config.on) {
    for (const descriptor of Object.keys(stateNode.config.on)) {
      if (descriptor === NULL_EVENT) {
        throw new Error('Null events ("") cannot be specified as a transition key. Use `always: { ... }` instead.');
      }
      const transitionsConfig = stateNode.config.on[descriptor];
      transitions.set(descriptor, toTransitionConfigArray(transitionsConfig).map((t) => formatTransition(stateNode, descriptor, t)));
    }
  }
  if (stateNode.config.onDone) {
    const descriptor = `xstate.done.state.${stateNode.id}`;
    transitions.set(descriptor, toTransitionConfigArray(stateNode.config.onDone).map((t) => formatTransition(stateNode, descriptor, t)));
  }
  for (const invokeDef of stateNode.invoke) {
    if (invokeDef.onDone) {
      const descriptor = `xstate.done.actor.${invokeDef.id}`;
      transitions.set(descriptor, toTransitionConfigArray(invokeDef.onDone).map((t) => formatTransition(stateNode, descriptor, t)));
    }
    if (invokeDef.onError) {
      const descriptor = `xstate.error.actor.${invokeDef.id}`;
      transitions.set(descriptor, toTransitionConfigArray(invokeDef.onError).map((t) => formatTransition(stateNode, descriptor, t)));
    }
    if (invokeDef.onSnapshot) {
      const descriptor = `xstate.snapshot.${invokeDef.id}`;
      transitions.set(descriptor, toTransitionConfigArray(invokeDef.onSnapshot).map((t) => formatTransition(stateNode, descriptor, t)));
    }
  }
  for (const delayedTransition of stateNode.after) {
    let existing = transitions.get(delayedTransition.eventType);
    if (!existing) {
      existing = [];
      transitions.set(delayedTransition.eventType, existing);
    }
    existing.push(delayedTransition);
  }
  return transitions;
}
function formatRouteTransitions(rootStateNode) {
  const routeTransitions = [];
  const collectRoutes = (states) => {
    Object.values(states).forEach((sn) => {
      if (sn.config.route && sn.config.id) {
        const routeId = sn.config.id;
        const userGuard = sn.config.route.guard;
        const routeMatches = ({
          event
        }) => event.to === `#${routeId}`;
        const transition = {
          ...sn.config.route,
          guard: userGuard ? and([routeMatches, userGuard]) : routeMatches,
          target: `#${routeId}`
        };
        routeTransitions.push(formatTransition(rootStateNode, "xstate.route", transition));
      }
      if (sn.states) {
        collectRoutes(sn.states);
      }
    });
  };
  collectRoutes(rootStateNode.states);
  if (routeTransitions.length > 0) {
    rootStateNode.transitions.set("xstate.route", routeTransitions);
  }
}
function formatInitialTransition(stateNode, _target) {
  const resolvedTarget = typeof _target === "string" ? stateNode.states[_target] : _target ? stateNode.states[_target.target] : undefined;
  if (!resolvedTarget && _target) {
    throw new Error(`Initial state node "${_target}" not found on parent state node #${stateNode.id}`);
  }
  const transition = {
    source: stateNode,
    actions: !_target || typeof _target === "string" ? [] : toArray(_target.actions),
    eventType: null,
    reenter: false,
    target: resolvedTarget ? [resolvedTarget] : [],
    meta: typeof _target === "object" ? _target.meta : undefined,
    description: typeof _target === "object" ? _target.description : undefined,
    toJSON: () => ({
      ...transition,
      source: `#${stateNode.id}`,
      target: resolvedTarget ? [`#${resolvedTarget.id}`] : []
    })
  };
  return transition;
}
function resolveTarget(stateNode, targets) {
  if (targets === undefined) {
    return;
  }
  return targets.map((target) => {
    if (typeof target !== "string") {
      return target;
    }
    if (isStateId(target)) {
      return stateNode.machine.getStateNodeById(target);
    }
    const isInternalTarget = target[0] === STATE_DELIMITER;
    if (isInternalTarget && !stateNode.parent) {
      return getStateNodeByPath(stateNode, target.slice(1));
    }
    const resolvedTarget = isInternalTarget ? stateNode.key + target : target;
    if (stateNode.parent) {
      try {
        const targetStateNode = getStateNodeByPath(stateNode.parent, resolvedTarget);
        return targetStateNode;
      } catch (err) {
        throw new Error(`Invalid transition definition for state node '${stateNode.id}':
${err.message}`);
      }
    } else {
      throw new Error(`Invalid target: "${target}" is not a valid target from the root node. Did you mean ".${target}"?`);
    }
  });
}
function resolveHistoryDefaultTransition(stateNode) {
  const normalizedTarget = normalizeTarget(stateNode.config.target);
  if (!normalizedTarget) {
    if (stateNode.parent.type === "parallel") {
      return {
        target: [stateNode.parent]
      };
    }
    return stateNode.parent.initial;
  }
  return {
    target: normalizedTarget.map((t) => typeof t === "string" ? getStateNodeByPath(stateNode.parent, t) : t)
  };
}
function isHistoryNode(stateNode) {
  return stateNode.type === "history";
}
function getInitialStateNodesWithTheirAncestors(stateNode) {
  const states = getInitialStateNodes(stateNode);
  for (const initialState of states) {
    for (const ancestor of getProperAncestors(initialState, stateNode)) {
      states.add(ancestor);
    }
  }
  return states;
}
function getInitialStateNodes(stateNode) {
  const set = new Set;
  function iter(descStateNode) {
    if (set.has(descStateNode)) {
      return;
    }
    set.add(descStateNode);
    if (descStateNode.type === "compound") {
      iter(descStateNode.initial.target[0]);
    } else if (descStateNode.type === "parallel") {
      for (const child of getChildren(descStateNode)) {
        iter(child);
      }
    }
  }
  iter(stateNode);
  return set;
}
function getStateNode(stateNode, stateKey) {
  if (isStateId(stateKey)) {
    return stateNode.machine.getStateNodeById(stateKey);
  }
  if (!stateNode.states) {
    throw new Error(`Unable to retrieve child state '${stateKey}' from '${stateNode.id}'; no child states exist.`);
  }
  const result = stateNode.states[stateKey];
  if (!result) {
    throw new Error(`Child state '${stateKey}' does not exist on '${stateNode.id}'`);
  }
  return result;
}
function getStateNodeByPath(stateNode, statePath) {
  if (typeof statePath === "string" && isStateId(statePath)) {
    try {
      return stateNode.machine.getStateNodeById(statePath);
    } catch {}
  }
  const arrayStatePath = toStatePath(statePath).slice();
  let currentStateNode = stateNode;
  while (arrayStatePath.length) {
    const key = arrayStatePath.shift();
    if (!key.length) {
      break;
    }
    currentStateNode = getStateNode(currentStateNode, key);
  }
  return currentStateNode;
}
function getStateNodes(stateNode, stateValue) {
  if (typeof stateValue === "string") {
    const childStateNode = stateNode.states[stateValue];
    if (!childStateNode) {
      throw new Error(`State '${stateValue}' does not exist on '${stateNode.id}'`);
    }
    return [stateNode, childStateNode];
  }
  const childStateKeys = Object.keys(stateValue);
  const childStateNodes = childStateKeys.map((subStateKey) => getStateNode(stateNode, subStateKey)).filter(Boolean);
  return [stateNode.machine.root, stateNode].concat(childStateNodes, childStateKeys.reduce((allSubStateNodes, subStateKey) => {
    const subStateNode = getStateNode(stateNode, subStateKey);
    if (!subStateNode) {
      return allSubStateNodes;
    }
    const subStateNodes = getStateNodes(subStateNode, stateValue[subStateKey]);
    return allSubStateNodes.concat(subStateNodes);
  }, []));
}
function transitionAtomicNode(stateNode, stateValue, snapshot, event) {
  const childStateNode = getStateNode(stateNode, stateValue);
  const next = childStateNode.next(snapshot, event);
  if (!next || !next.length) {
    return stateNode.next(snapshot, event);
  }
  return next;
}
function transitionCompoundNode(stateNode, stateValue, snapshot, event) {
  const subStateKeys = Object.keys(stateValue);
  const childStateNode = getStateNode(stateNode, subStateKeys[0]);
  const next = transitionNode(childStateNode, stateValue[subStateKeys[0]], snapshot, event);
  if (!next || !next.length) {
    return stateNode.next(snapshot, event);
  }
  return next;
}
function transitionParallelNode(stateNode, stateValue, snapshot, event) {
  const allInnerTransitions = [];
  for (const subStateKey of Object.keys(stateValue)) {
    const subStateValue = stateValue[subStateKey];
    if (!subStateValue) {
      continue;
    }
    const subStateNode = getStateNode(stateNode, subStateKey);
    const innerTransitions = transitionNode(subStateNode, subStateValue, snapshot, event);
    if (innerTransitions) {
      allInnerTransitions.push(...innerTransitions);
    }
  }
  if (!allInnerTransitions.length) {
    return stateNode.next(snapshot, event);
  }
  return allInnerTransitions;
}
function transitionNode(stateNode, stateValue, snapshot, event) {
  if (typeof stateValue === "string") {
    return transitionAtomicNode(stateNode, stateValue, snapshot, event);
  }
  if (Object.keys(stateValue).length === 1) {
    return transitionCompoundNode(stateNode, stateValue, snapshot, event);
  }
  return transitionParallelNode(stateNode, stateValue, snapshot, event);
}
function getHistoryNodes(stateNode) {
  return Object.keys(stateNode.states).map((key) => stateNode.states[key]).filter((sn) => sn.type === "history");
}
function isDescendant(childStateNode, parentStateNode) {
  let marker = childStateNode;
  while (marker.parent && marker.parent !== parentStateNode) {
    marker = marker.parent;
  }
  return marker.parent === parentStateNode;
}
function hasIntersection(s1, s2) {
  const set1 = new Set(s1);
  const set2 = new Set(s2);
  for (const item of set1) {
    if (set2.has(item)) {
      return true;
    }
  }
  for (const item of set2) {
    if (set1.has(item)) {
      return true;
    }
  }
  return false;
}
function removeConflictingTransitions(enabledTransitions, stateNodeSet, historyValue) {
  const filteredTransitions = new Set;
  for (const t1 of enabledTransitions) {
    let t1Preempted = false;
    const transitionsToRemove = new Set;
    for (const t2 of filteredTransitions) {
      if (hasIntersection(computeExitSet([t1], stateNodeSet, historyValue), computeExitSet([t2], stateNodeSet, historyValue))) {
        if (isDescendant(t1.source, t2.source)) {
          transitionsToRemove.add(t2);
        } else {
          t1Preempted = true;
          break;
        }
      }
    }
    if (!t1Preempted) {
      for (const t3 of transitionsToRemove) {
        filteredTransitions.delete(t3);
      }
      filteredTransitions.add(t1);
    }
  }
  return Array.from(filteredTransitions);
}
function findLeastCommonAncestor(stateNodes) {
  const [head, ...tail] = stateNodes;
  for (const ancestor of getProperAncestors(head, undefined)) {
    if (tail.every((sn) => isDescendant(sn, ancestor))) {
      return ancestor;
    }
  }
}
function getEffectiveTargetStates(transition, historyValue) {
  if (!transition.target) {
    return [];
  }
  const targets = new Set;
  for (const targetNode of transition.target) {
    if (isHistoryNode(targetNode)) {
      if (historyValue[targetNode.id]) {
        for (const node of historyValue[targetNode.id]) {
          targets.add(node);
        }
      } else {
        for (const node of getEffectiveTargetStates(resolveHistoryDefaultTransition(targetNode), historyValue)) {
          targets.add(node);
        }
      }
    } else {
      targets.add(targetNode);
    }
  }
  return [...targets];
}
function getTransitionDomain(transition, historyValue) {
  const targetStates = getEffectiveTargetStates(transition, historyValue);
  if (!targetStates) {
    return;
  }
  if (!transition.reenter && targetStates.every((target) => target === transition.source || isDescendant(target, transition.source))) {
    return transition.source;
  }
  const lca = findLeastCommonAncestor(targetStates.concat(transition.source));
  if (lca) {
    return lca;
  }
  if (transition.reenter) {
    return;
  }
  return transition.source.machine.root;
}
function computeExitSet(transitions, stateNodeSet, historyValue) {
  const statesToExit = new Set;
  for (const t of transitions) {
    if (t.target?.length) {
      const domain = getTransitionDomain(t, historyValue);
      if (t.reenter && t.source === domain) {
        statesToExit.add(domain);
      }
      for (const stateNode of stateNodeSet) {
        if (isDescendant(stateNode, domain)) {
          statesToExit.add(stateNode);
        }
      }
    }
  }
  return [...statesToExit];
}
function areStateNodeCollectionsEqual(prevStateNodes, nextStateNodeSet) {
  if (prevStateNodes.length !== nextStateNodeSet.size) {
    return false;
  }
  for (const node of prevStateNodes) {
    if (!nextStateNodeSet.has(node)) {
      return false;
    }
  }
  return true;
}
function initialMicrostep(root, preInitialState, actorScope, initEvent, internalQueue) {
  return microstep([{
    target: [...getInitialStateNodes(root)],
    source: root,
    reenter: true,
    actions: [],
    eventType: null,
    toJSON: null
  }], preInitialState, actorScope, initEvent, true, internalQueue);
}
function microstep(transitions, currentSnapshot, actorScope, event, isInitial, internalQueue) {
  const actions = [];
  if (!transitions.length) {
    return [currentSnapshot, actions];
  }
  const originalExecutor = actorScope.actionExecutor;
  actorScope.actionExecutor = (action) => {
    actions.push(action);
    originalExecutor(action);
  };
  try {
    const mutStateNodeSet = new Set(currentSnapshot._nodes);
    let historyValue = currentSnapshot.historyValue;
    const filteredTransitions = removeConflictingTransitions(transitions, mutStateNodeSet, historyValue);
    let nextState = currentSnapshot;
    if (!isInitial) {
      [nextState, historyValue] = exitStates(nextState, event, actorScope, filteredTransitions, mutStateNodeSet, historyValue, internalQueue, actorScope.actionExecutor);
    }
    nextState = resolveActionsAndContext(nextState, event, actorScope, filteredTransitions.flatMap((t) => t.actions), internalQueue, undefined);
    nextState = enterStates(nextState, event, actorScope, filteredTransitions, mutStateNodeSet, internalQueue, historyValue, isInitial);
    const nextStateNodes = [...mutStateNodeSet];
    if (nextState.status === "done") {
      nextState = resolveActionsAndContext(nextState, event, actorScope, nextStateNodes.sort((a, b) => b.order - a.order).flatMap((state) => state.exit), internalQueue, undefined);
    }
    try {
      if (historyValue === currentSnapshot.historyValue && areStateNodeCollectionsEqual(currentSnapshot._nodes, mutStateNodeSet)) {
        return [nextState, actions];
      }
      return [cloneMachineSnapshot(nextState, {
        _nodes: nextStateNodes,
        historyValue
      }), actions];
    } catch (e) {
      throw e;
    }
  } finally {
    actorScope.actionExecutor = originalExecutor;
  }
}
function getMachineOutput(snapshot, event, actorScope, rootNode, rootCompletionNode) {
  if (rootNode.output === undefined) {
    return;
  }
  const doneStateEvent = createDoneStateEvent(rootCompletionNode.id, rootCompletionNode.output !== undefined && rootCompletionNode.parent ? resolveOutput(rootCompletionNode.output, snapshot.context, event, actorScope.self) : undefined);
  return resolveOutput(rootNode.output, snapshot.context, doneStateEvent, actorScope.self);
}
function enterStates(currentSnapshot, event, actorScope, filteredTransitions, mutStateNodeSet, internalQueue, historyValue, isInitial) {
  let nextSnapshot = currentSnapshot;
  const statesToEnter = new Set;
  const statesForDefaultEntry = new Set;
  computeEntrySet(filteredTransitions, historyValue, statesForDefaultEntry, statesToEnter);
  if (isInitial) {
    statesForDefaultEntry.add(currentSnapshot.machine.root);
  }
  const completedNodes = new Set;
  for (const stateNodeToEnter of [...statesToEnter].sort((a, b) => a.order - b.order)) {
    mutStateNodeSet.add(stateNodeToEnter);
    const actions = [];
    actions.push(...stateNodeToEnter.entry);
    for (const invokeDef of stateNodeToEnter.invoke) {
      actions.push(spawnChild(invokeDef.src, {
        ...invokeDef,
        syncSnapshot: !!invokeDef.onSnapshot
      }));
    }
    if (statesForDefaultEntry.has(stateNodeToEnter)) {
      const initialActions = stateNodeToEnter.initial.actions;
      actions.push(...initialActions);
    }
    nextSnapshot = resolveActionsAndContext(nextSnapshot, event, actorScope, actions, internalQueue, stateNodeToEnter.invoke.map((invokeDef) => invokeDef.id));
    if (stateNodeToEnter.type === "final") {
      const parent = stateNodeToEnter.parent;
      let ancestorMarker = parent?.type === "parallel" ? parent : parent?.parent;
      let rootCompletionNode = ancestorMarker || stateNodeToEnter;
      if (parent?.type === "compound") {
        internalQueue.push(createDoneStateEvent(parent.id, stateNodeToEnter.output !== undefined ? resolveOutput(stateNodeToEnter.output, nextSnapshot.context, event, actorScope.self) : undefined));
      }
      while (ancestorMarker?.type === "parallel" && !completedNodes.has(ancestorMarker) && isInFinalState(mutStateNodeSet, ancestorMarker)) {
        completedNodes.add(ancestorMarker);
        internalQueue.push(createDoneStateEvent(ancestorMarker.id));
        rootCompletionNode = ancestorMarker;
        ancestorMarker = ancestorMarker.parent;
      }
      if (ancestorMarker) {
        continue;
      }
      nextSnapshot = cloneMachineSnapshot(nextSnapshot, {
        status: "done",
        output: getMachineOutput(nextSnapshot, event, actorScope, nextSnapshot.machine.root, rootCompletionNode)
      });
    }
  }
  return nextSnapshot;
}
function computeEntrySet(transitions, historyValue, statesForDefaultEntry, statesToEnter) {
  for (const t of transitions) {
    const domain = getTransitionDomain(t, historyValue);
    for (const s of t.target || []) {
      if (!isHistoryNode(s) && (t.source !== s || t.source !== domain || t.reenter)) {
        statesToEnter.add(s);
        statesForDefaultEntry.add(s);
      }
      addDescendantStatesToEnter(s, historyValue, statesForDefaultEntry, statesToEnter);
    }
    const targetStates = getEffectiveTargetStates(t, historyValue);
    for (const s of targetStates) {
      const ancestors = getProperAncestors(s, domain);
      if (domain?.type === "parallel") {
        ancestors.push(domain);
      }
      addAncestorStatesToEnter(statesToEnter, historyValue, statesForDefaultEntry, ancestors, !t.source.parent && t.reenter ? undefined : domain);
    }
  }
}
function addDescendantStatesToEnter(stateNode, historyValue, statesForDefaultEntry, statesToEnter) {
  if (isHistoryNode(stateNode)) {
    if (historyValue[stateNode.id]) {
      const historyStateNodes = historyValue[stateNode.id];
      for (const s of historyStateNodes) {
        statesToEnter.add(s);
        addDescendantStatesToEnter(s, historyValue, statesForDefaultEntry, statesToEnter);
      }
      for (const s of historyStateNodes) {
        addProperAncestorStatesToEnter(s, stateNode.parent, statesToEnter, historyValue, statesForDefaultEntry);
      }
    } else {
      const historyDefaultTransition = resolveHistoryDefaultTransition(stateNode);
      for (const s of historyDefaultTransition.target) {
        statesToEnter.add(s);
        if (historyDefaultTransition === stateNode.parent?.initial) {
          statesForDefaultEntry.add(stateNode.parent);
        }
        addDescendantStatesToEnter(s, historyValue, statesForDefaultEntry, statesToEnter);
      }
      for (const s of historyDefaultTransition.target) {
        addProperAncestorStatesToEnter(s, stateNode.parent, statesToEnter, historyValue, statesForDefaultEntry);
      }
    }
  } else {
    if (stateNode.type === "compound") {
      const [initialState] = stateNode.initial.target;
      if (!isHistoryNode(initialState)) {
        statesToEnter.add(initialState);
        statesForDefaultEntry.add(initialState);
      }
      addDescendantStatesToEnter(initialState, historyValue, statesForDefaultEntry, statesToEnter);
      addProperAncestorStatesToEnter(initialState, stateNode, statesToEnter, historyValue, statesForDefaultEntry);
    } else {
      if (stateNode.type === "parallel") {
        for (const child of getChildren(stateNode).filter((sn) => !isHistoryNode(sn))) {
          if (![...statesToEnter].some((s) => isDescendant(s, child))) {
            if (!isHistoryNode(child)) {
              statesToEnter.add(child);
              statesForDefaultEntry.add(child);
            }
            addDescendantStatesToEnter(child, historyValue, statesForDefaultEntry, statesToEnter);
          }
        }
      }
    }
  }
}
function addAncestorStatesToEnter(statesToEnter, historyValue, statesForDefaultEntry, ancestors, reentrancyDomain) {
  for (const anc of ancestors) {
    if (!reentrancyDomain || isDescendant(anc, reentrancyDomain)) {
      statesToEnter.add(anc);
    }
    if (anc.type === "parallel") {
      for (const child of getChildren(anc).filter((sn) => !isHistoryNode(sn))) {
        if (![...statesToEnter].some((s) => isDescendant(s, child))) {
          statesToEnter.add(child);
          addDescendantStatesToEnter(child, historyValue, statesForDefaultEntry, statesToEnter);
        }
      }
    }
  }
}
function addProperAncestorStatesToEnter(stateNode, toStateNode, statesToEnter, historyValue, statesForDefaultEntry) {
  addAncestorStatesToEnter(statesToEnter, historyValue, statesForDefaultEntry, getProperAncestors(stateNode, toStateNode));
}
function exitStates(currentSnapshot, event, actorScope, transitions, mutStateNodeSet, historyValue, internalQueue, _actionExecutor) {
  let nextSnapshot = currentSnapshot;
  const statesToExit = computeExitSet(transitions, mutStateNodeSet, historyValue);
  statesToExit.sort((a, b) => b.order - a.order);
  let changedHistory;
  for (const exitStateNode of statesToExit) {
    for (const historyNode of getHistoryNodes(exitStateNode)) {
      let predicate;
      if (historyNode.history === "deep") {
        predicate = (sn) => isAtomicStateNode(sn) && isDescendant(sn, exitStateNode);
      } else {
        predicate = (sn) => {
          return sn.parent === exitStateNode;
        };
      }
      changedHistory ??= {
        ...historyValue
      };
      changedHistory[historyNode.id] = Array.from(mutStateNodeSet).filter(predicate);
    }
  }
  for (const s of statesToExit) {
    nextSnapshot = resolveActionsAndContext(nextSnapshot, event, actorScope, [...s.exit, ...s.invoke.map((def) => stopChild(def.id))], internalQueue, undefined);
    mutStateNodeSet.delete(s);
  }
  return [nextSnapshot, changedHistory || historyValue];
}
function getAction(machine, actionType) {
  return machine.implementations.actions[actionType];
}
function resolveAndExecuteActionsWithContext(currentSnapshot, event, actorScope, actions, extra, retries) {
  const {
    machine
  } = currentSnapshot;
  let intermediateSnapshot = currentSnapshot;
  for (const action of actions) {
    const isInline = typeof action === "function";
    const resolvedAction = isInline ? action : getAction(machine, typeof action === "string" ? action : action.type);
    const actionArgs = {
      context: intermediateSnapshot.context,
      event,
      self: actorScope.self,
      system: actorScope.system
    };
    const actionParams = isInline || typeof action === "string" ? undefined : ("params" in action) ? typeof action.params === "function" ? action.params({
      context: intermediateSnapshot.context,
      event
    }) : action.params : undefined;
    if (!resolvedAction || !("resolve" in resolvedAction)) {
      actorScope.actionExecutor({
        type: typeof action === "string" ? action : typeof action === "object" ? action.type : action.name || "(anonymous)",
        info: actionArgs,
        params: actionParams,
        exec: resolvedAction
      });
      continue;
    }
    const builtinAction = resolvedAction;
    const [nextState, params, actions] = builtinAction.resolve(actorScope, intermediateSnapshot, actionArgs, actionParams, resolvedAction, extra);
    intermediateSnapshot = nextState;
    if ("retryResolve" in builtinAction) {
      retries?.push([builtinAction, params]);
    }
    if ("execute" in builtinAction) {
      actorScope.actionExecutor({
        type: builtinAction.type,
        info: actionArgs,
        params,
        exec: builtinAction.execute.bind(null, actorScope, params)
      });
    }
    if (actions) {
      intermediateSnapshot = resolveAndExecuteActionsWithContext(intermediateSnapshot, event, actorScope, actions, extra, retries);
    }
  }
  return intermediateSnapshot;
}
function resolveActionsAndContext(currentSnapshot, event, actorScope, actions, internalQueue, deferredActorIds) {
  const retries = deferredActorIds ? [] : undefined;
  const nextState = resolveAndExecuteActionsWithContext(currentSnapshot, event, actorScope, actions, {
    internalQueue,
    deferredActorIds
  }, retries);
  retries?.forEach(([builtinAction, params]) => {
    builtinAction.retryResolve(actorScope, nextState, params);
  });
  return nextState;
}
function macrostep(snapshot, event, actorScope, internalQueue) {
  if (event.type === WILDCARD) {
    throw new Error(`An event cannot have the wildcard type ('${WILDCARD}')`);
  }
  let nextSnapshot = snapshot;
  const microsteps = [];
  function addMicrostep(step, event, transitions) {
    actorScope.system._sendInspectionEvent({
      type: "@xstate.microstep",
      actorRef: actorScope.self,
      event,
      snapshot: step[0],
      _transitions: transitions
    });
    microsteps.push(step);
  }
  if (event.type === XSTATE_STOP) {
    nextSnapshot = cloneMachineSnapshot(stopChildren(nextSnapshot, event, actorScope), {
      status: "stopped"
    });
    addMicrostep([nextSnapshot, []], event, []);
    return {
      snapshot: nextSnapshot,
      microsteps
    };
  }
  let nextEvent = event;
  if (nextEvent.type !== XSTATE_INIT) {
    const currentEvent = nextEvent;
    const isErr = isErrorActorEvent(currentEvent);
    const transitions = selectTransitions(currentEvent, nextSnapshot);
    if (isErr && !transitions.length) {
      nextSnapshot = cloneMachineSnapshot(stopChildren(nextSnapshot, currentEvent, actorScope), {
        status: "error",
        error: currentEvent.error
      });
      addMicrostep([nextSnapshot, []], currentEvent, []);
      return {
        snapshot: nextSnapshot,
        microsteps
      };
    }
    const step = microstep(transitions, snapshot, actorScope, nextEvent, false, internalQueue);
    nextSnapshot = step[0];
    addMicrostep(step, currentEvent, transitions);
  }
  let shouldSelectEventlessTransitions = true;
  const maxIterations = snapshot.machine.options?.maxIterations ?? Infinity;
  let iterationCount = 0;
  while (nextSnapshot.status === "active") {
    iterationCount++;
    if (iterationCount > maxIterations) {
      throw new Error(`Infinite loop detected: the machine has processed more than ${maxIterations} microsteps without reaching a stable state. This usually happens when there's a cycle of transitions (e.g., eventless transitions or raised events causing state A -> B -> C -> A).`);
    }
    let enabledTransitions = shouldSelectEventlessTransitions ? selectEventlessTransitions(nextSnapshot, nextEvent) : [];
    const previousState = enabledTransitions.length ? nextSnapshot : undefined;
    if (!enabledTransitions.length) {
      if (!internalQueue.length) {
        break;
      }
      nextEvent = internalQueue.shift();
      enabledTransitions = selectTransitions(nextEvent, nextSnapshot);
    }
    const step = microstep(enabledTransitions, nextSnapshot, actorScope, nextEvent, false, internalQueue);
    nextSnapshot = step[0];
    shouldSelectEventlessTransitions = nextSnapshot !== previousState;
    addMicrostep(step, nextEvent, enabledTransitions);
  }
  if (nextSnapshot.status !== "active") {
    stopChildren(nextSnapshot, nextEvent, actorScope);
  }
  return {
    snapshot: nextSnapshot,
    microsteps
  };
}
function stopChildren(nextState, event, actorScope) {
  return resolveActionsAndContext(nextState, event, actorScope, Object.values(nextState.children).map((child) => stopChild(child)), [], undefined);
}
function selectTransitions(event, nextState) {
  return nextState.machine.getTransitionData(nextState, event);
}
function selectEventlessTransitions(nextState, event) {
  const enabledTransitionSet = new Set;
  const atomicStates = nextState._nodes.filter(isAtomicStateNode);
  for (const stateNode of atomicStates) {
    loop:
      for (const s of [stateNode].concat(getProperAncestors(stateNode, undefined))) {
        if (!s.always) {
          continue;
        }
        for (const transition of s.always) {
          if (transition.guard === undefined || evaluateGuard(transition.guard, nextState.context, event, nextState)) {
            enabledTransitionSet.add(transition);
            break loop;
          }
        }
      }
  }
  return removeConflictingTransitions(Array.from(enabledTransitionSet), new Set(nextState._nodes), nextState.historyValue);
}
function resolveStateValue(rootNode, stateValue) {
  const allStateNodes = getAllStateNodes(getStateNodes(rootNode, stateValue));
  return getStateValue(rootNode, [...allStateNodes]);
}
function isMachineSnapshot(value) {
  return !!value && typeof value === "object" && "machine" in value && "value" in value;
}
var machineSnapshotMatches = function matches(testValue) {
  return matchesState(testValue, this.value);
};
var machineSnapshotHasTag = function hasTag(tag) {
  return this.tags.has(tag);
};
var machineSnapshotCan = function can(event) {
  if (!this.machine) {
    console.warn(`state.can(...) used outside of a machine-created State object; this will always return false.`);
  }
  const transitionData = this.machine.getTransitionData(this, event);
  return !!transitionData?.length && transitionData.some((t) => t.target !== undefined || t.actions.length);
};
var machineSnapshotToJSON = function toJSON() {
  const {
    _nodes: nodes,
    tags,
    machine,
    getMeta,
    toJSON,
    can,
    hasTag,
    matches,
    ...jsonValues
  } = this;
  return {
    ...jsonValues,
    tags: Array.from(tags)
  };
};
var machineSnapshotGetMeta = function getMeta() {
  return this._nodes.reduce((acc, stateNode) => {
    if (stateNode.meta !== undefined) {
      acc[stateNode.id] = stateNode.meta;
    }
    return acc;
  }, {});
};
function createMachineSnapshot(config, machine) {
  return {
    status: config.status,
    output: config.output,
    error: config.error,
    machine,
    context: config.context,
    _nodes: config._nodes,
    value: getStateValue(machine.root, config._nodes),
    tags: new Set(config._nodes.flatMap((sn) => sn.tags)),
    children: config.children,
    historyValue: config.historyValue || {},
    matches: machineSnapshotMatches,
    hasTag: machineSnapshotHasTag,
    can: machineSnapshotCan,
    getMeta: machineSnapshotGetMeta,
    toJSON: machineSnapshotToJSON
  };
}
function cloneMachineSnapshot(snapshot, config = {}) {
  return createMachineSnapshot({
    ...snapshot,
    ...config
  }, snapshot.machine);
}
function serializeHistoryValue(historyValue) {
  if (typeof historyValue !== "object" || historyValue === null) {
    return {};
  }
  const result = {};
  for (const key in historyValue) {
    const value = historyValue[key];
    if (Array.isArray(value)) {
      result[key] = value.map((item) => ({
        id: item.id
      }));
    }
  }
  return result;
}
function getPersistedSnapshot(snapshot, options) {
  const {
    _nodes: nodes,
    tags,
    machine,
    children,
    context,
    can,
    hasTag,
    matches,
    getMeta,
    toJSON,
    ...jsonValues
  } = snapshot;
  const childrenJson = {};
  for (const id in children) {
    const child = children[id];
    if (typeof child.src !== "string" && (!options || !("__unsafeAllowInlineActors" in options))) {
      throw new Error("An inline child actor cannot be persisted.");
    }
    childrenJson[id] = {
      snapshot: child.getPersistedSnapshot(options),
      src: child.src,
      systemId: child.systemId,
      syncSnapshot: child._syncSnapshot
    };
  }
  const persisted = {
    ...jsonValues,
    context: persistContext(context),
    children: childrenJson,
    historyValue: serializeHistoryValue(jsonValues.historyValue)
  };
  return persisted;
}
function persistContext(contextPart) {
  let copy;
  for (const key in contextPart) {
    const value = contextPart[key];
    if (value && typeof value === "object") {
      if ("sessionId" in value && "send" in value && "ref" in value) {
        copy ??= Array.isArray(contextPart) ? contextPart.slice() : {
          ...contextPart
        };
        copy[key] = {
          xstate$$type: $$ACTOR_TYPE,
          id: value.id
        };
      } else {
        const result = persistContext(value);
        if (result !== value) {
          copy ??= Array.isArray(contextPart) ? contextPart.slice() : {
            ...contextPart
          };
          copy[key] = result;
        }
      }
    }
  }
  return copy ?? contextPart;
}
function resolveRaise(_, snapshot, args, actionParams, {
  event: eventOrExpr,
  id,
  delay
}, {
  internalQueue
}) {
  const delaysMap = snapshot.machine.implementations.delays;
  if (typeof eventOrExpr === "string") {
    throw new Error(`Only event objects may be used with raise; use raise({ type: "${eventOrExpr}" }) instead`);
  }
  const resolvedEvent = typeof eventOrExpr === "function" ? eventOrExpr(args, actionParams) : eventOrExpr;
  let resolvedDelay;
  if (typeof delay === "string") {
    const configDelay = delaysMap && delaysMap[delay];
    resolvedDelay = typeof configDelay === "function" ? configDelay(args, actionParams) : configDelay;
  } else {
    resolvedDelay = typeof delay === "function" ? delay(args, actionParams) : delay;
  }
  if (typeof resolvedDelay !== "number") {
    internalQueue.push(resolvedEvent);
  }
  return [snapshot, {
    event: resolvedEvent,
    id,
    delay: resolvedDelay
  }, undefined];
}
function executeRaise(actorScope, params) {
  const {
    event,
    delay,
    id
  } = params;
  if (typeof delay === "number") {
    actorScope.defer(() => {
      const self2 = actorScope.self;
      actorScope.system.scheduler.schedule(self2, self2, event, delay, id);
    });
    return;
  }
}
function raise(eventOrExpr, options) {
  if (executingCustomAction) {
    console.warn("Custom actions should not call `raise()` directly, as it is not imperative. See https://stately.ai/docs/actions#built-in-actions for more details.");
  }
  function raise(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  raise.type = "xstate.raise";
  raise.event = eventOrExpr;
  raise.id = options?.id;
  raise.delay = options?.delay;
  raise.resolve = resolveRaise;
  raise.execute = executeRaise;
  return raise;
}
// ../../node_modules/.bun/xstate@5.33.4/node_modules/xstate/dist/assign-90d82ff9.development.esm.js
function createSpawner(actorScope, {
  machine,
  context
}, event, spawnedChildren) {
  const spawn = (src, options) => {
    if (typeof src === "string") {
      const logic = resolveReferencedActor(machine, src);
      if (!logic) {
        throw new Error(`Actor logic '${src}' not implemented in machine '${machine.id}'`);
      }
      const actorRef = createActor(logic, {
        id: options?.id,
        parent: actorScope.self,
        syncSnapshot: options?.syncSnapshot,
        input: typeof options?.input === "function" ? options.input({
          context,
          event,
          self: actorScope.self
        }) : options?.input,
        src,
        systemId: options?.systemId
      });
      spawnedChildren[actorRef.id] = actorRef;
      return actorRef;
    } else {
      const actorRef = createActor(src, {
        id: options?.id,
        parent: actorScope.self,
        syncSnapshot: options?.syncSnapshot,
        input: options?.input,
        src,
        systemId: options?.systemId
      });
      return actorRef;
    }
  };
  return (src, options) => {
    const actorRef = spawn(src, options);
    spawnedChildren[actorRef.id] = actorRef;
    actorScope.defer(() => {
      if (actorRef._processingStatus === ProcessingStatus.Stopped) {
        return;
      }
      actorRef.start();
    });
    return actorRef;
  };
}
function resolveAssign(actorScope, snapshot, actionArgs, actionParams, {
  assignment
}) {
  if (!snapshot.context) {
    throw new Error("Cannot assign to undefined `context`. Ensure that `context` is defined in the machine config.");
  }
  const spawnedChildren = {};
  const assignArgs = {
    context: snapshot.context,
    event: actionArgs.event,
    spawn: createSpawner(actorScope, snapshot, actionArgs.event, spawnedChildren),
    self: actorScope.self,
    system: actorScope.system
  };
  let partialUpdate = {};
  if (typeof assignment === "function") {
    partialUpdate = assignment(assignArgs, actionParams);
  } else {
    for (const key of Object.keys(assignment)) {
      const propAssignment = assignment[key];
      partialUpdate[key] = typeof propAssignment === "function" ? propAssignment(assignArgs, actionParams) : propAssignment;
    }
  }
  const updatedContext = Object.assign({}, snapshot.context, partialUpdate);
  return [cloneMachineSnapshot(snapshot, {
    context: updatedContext,
    children: Object.keys(spawnedChildren).length ? {
      ...snapshot.children,
      ...spawnedChildren
    } : snapshot.children
  }), undefined, undefined];
}
function assign(assignment) {
  if (executingCustomAction) {
    console.warn("Custom actions should not call `assign()` directly, as it is not imperative. See https://stately.ai/docs/actions#built-in-actions for more details.");
  }
  function assign(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  assign.type = "xstate.assign";
  assign.assignment = assignment;
  assign.resolve = resolveAssign;
  return assign;
}

// ../../node_modules/.bun/xstate@5.33.4/node_modules/xstate/dist/StateMachine-ebb67171.development.esm.js
var cache = new WeakMap;
function memo(object, key, fn) {
  let memoizedData = cache.get(object);
  if (!memoizedData) {
    memoizedData = {
      [key]: fn()
    };
    cache.set(object, memoizedData);
  } else if (!(key in memoizedData)) {
    memoizedData[key] = fn();
  }
  return memoizedData[key];
}
var EMPTY_OBJECT = {};
var toSerializableAction = (action) => {
  if (typeof action === "string") {
    return {
      type: action
    };
  }
  if (typeof action === "function") {
    if ("resolve" in action) {
      return {
        type: action.type
      };
    }
    return {
      type: action.name
    };
  }
  return action;
};

class StateNode {
  constructor(config, options) {
    this.config = config;
    this.key = undefined;
    this.id = undefined;
    this.type = undefined;
    this.path = undefined;
    this.states = undefined;
    this.history = undefined;
    this.entry = undefined;
    this.exit = undefined;
    this.parent = undefined;
    this.machine = undefined;
    this.meta = undefined;
    this.output = undefined;
    this.order = -1;
    this.description = undefined;
    this.tags = [];
    this.transitions = undefined;
    this.always = undefined;
    this.parent = options._parent;
    this.key = options._key;
    this.machine = options._machine;
    this.path = this.parent ? this.parent.path.concat(this.key) : [];
    this.id = this.config.id || [this.machine.id, ...this.path].join(STATE_DELIMITER);
    this.type = this.config.type || (this.config.states && Object.keys(this.config.states).length ? "compound" : this.config.history ? "history" : "atomic");
    this.description = this.config.description;
    this.order = this.machine.idMap.size;
    this.machine.idMap.set(this.id, this);
    this.states = this.config.states ? mapValues(this.config.states, (stateConfig, key) => {
      const stateNode = new StateNode(stateConfig, {
        _parent: this,
        _key: key,
        _machine: this.machine
      });
      return stateNode;
    }) : EMPTY_OBJECT;
    if (this.type === "compound" && !this.config.initial) {
      throw new Error(`No initial state specified for compound state node "#${this.id}". Try adding { initial: "${Object.keys(this.states)[0]}" } to the state config.`);
    }
    this.history = this.config.history === true ? "shallow" : this.config.history || false;
    this.entry = toArray(this.config.entry).slice();
    this.exit = toArray(this.config.exit).slice();
    this.meta = this.config.meta;
    this.output = this.type === "final" || !this.parent ? this.config.output : undefined;
    this.tags = toArray(config.tags).slice();
  }
  _initialize() {
    this.transitions = formatTransitions(this);
    if (this.config.always) {
      this.always = toTransitionConfigArray(this.config.always).map((t) => formatTransition(this, NULL_EVENT, t));
    }
    Object.keys(this.states).forEach((key) => {
      this.states[key]._initialize();
    });
  }
  get definition() {
    return {
      id: this.id,
      key: this.key,
      version: this.machine.version,
      type: this.type,
      initial: this.initial ? {
        target: this.initial.target,
        source: this,
        actions: this.initial.actions.map(toSerializableAction),
        eventType: null,
        reenter: false,
        meta: this.initial.meta,
        description: this.initial.description,
        toJSON: () => ({
          target: this.initial.target.map((t) => `#${t.id}`),
          source: `#${this.id}`,
          actions: this.initial.actions.map(toSerializableAction),
          eventType: null,
          meta: this.initial.meta,
          description: this.initial.description
        })
      } : undefined,
      history: this.history,
      states: mapValues(this.states, (state) => state.definition),
      on: this.on,
      transitions: [...this.transitions.values()].flat().map((t) => ({
        ...t,
        actions: t.actions.map(toSerializableAction)
      })),
      entry: this.entry.map(toSerializableAction),
      exit: this.exit.map(toSerializableAction),
      meta: this.meta,
      order: this.order || -1,
      output: this.output,
      invoke: this.invoke,
      description: this.description,
      tags: this.tags
    };
  }
  toJSON() {
    return this.definition;
  }
  get invoke() {
    return memo(this, "invoke", () => toArray(this.config.invoke).map((invokeConfig, i) => {
      const {
        src,
        systemId
      } = invokeConfig;
      const resolvedId = invokeConfig.id ?? createInvokeId(this.id, i);
      const sourceName = typeof src === "string" ? src : `xstate.invoke.${createInvokeId(this.id, i)}`;
      return {
        ...invokeConfig,
        src: sourceName,
        id: resolvedId,
        systemId,
        toJSON() {
          const {
            onDone,
            onError,
            ...invokeDefValues
          } = invokeConfig;
          return {
            ...invokeDefValues,
            type: "xstate.invoke",
            src: sourceName,
            id: resolvedId
          };
        }
      };
    }));
  }
  get on() {
    return memo(this, "on", () => {
      const transitions = this.transitions;
      return [...transitions].flatMap(([descriptor, t]) => t.map((t) => [descriptor, t])).reduce((map, [descriptor, transition]) => {
        map[descriptor] = map[descriptor] || [];
        map[descriptor].push(transition);
        return map;
      }, {});
    });
  }
  get after() {
    return memo(this, "delayedTransitions", () => getDelayedTransitions(this));
  }
  get initial() {
    return memo(this, "initial", () => formatInitialTransition(this, this.config.initial));
  }
  next(snapshot, event) {
    const eventType = event.type;
    const actions = [];
    let selectedTransition;
    const candidates = memo(this, `candidates-${eventType}`, () => getCandidates(this, eventType));
    for (const candidate of candidates) {
      const {
        guard
      } = candidate;
      const resolvedContext = snapshot.context;
      let guardPassed = false;
      try {
        guardPassed = !guard || evaluateGuard(guard, resolvedContext, event, snapshot);
      } catch (err) {
        const guardType = typeof guard === "string" ? guard : typeof guard === "object" ? guard.type : undefined;
        throw new Error(`Unable to evaluate guard ${guardType ? `'${guardType}' ` : ""}in transition for event '${eventType}' in state node '${this.id}':
${err.message}`);
      }
      if (guardPassed) {
        actions.push(...candidate.actions);
        selectedTransition = candidate;
        break;
      }
    }
    return selectedTransition ? [selectedTransition] : undefined;
  }
  get events() {
    return memo(this, "events", () => {
      const {
        states
      } = this;
      const events = new Set(this.ownEvents);
      if (states) {
        for (const stateId of Object.keys(states)) {
          const state = states[stateId];
          if (state.states) {
            for (const event of state.events) {
              events.add(`${event}`);
            }
          }
        }
      }
      return Array.from(events);
    });
  }
  get ownEvents() {
    const keys = Object.keys(Object.fromEntries(this.transitions));
    const events = new Set(keys.filter((descriptor) => {
      return this.transitions.get(descriptor).some((transition) => !(!transition.target && !transition.actions.length && !transition.reenter));
    }));
    return Array.from(events);
  }
}
var STATE_IDENTIFIER2 = "#";

class StateMachine {
  constructor(config, implementations) {
    this.config = config;
    this.version = undefined;
    this.schemas = undefined;
    this.implementations = undefined;
    this.options = undefined;
    this.__xstatenode = true;
    this.idMap = new Map;
    this.root = undefined;
    this.id = undefined;
    this.states = undefined;
    this.events = undefined;
    this.id = config.id || "(machine)";
    this.implementations = {
      actors: implementations?.actors ?? {},
      actions: implementations?.actions ?? {},
      delays: implementations?.delays ?? {},
      guards: implementations?.guards ?? {}
    };
    this.version = this.config.version;
    this.schemas = this.config.schemas;
    this.options = {
      maxIterations: Infinity,
      ...this.config.options
    };
    this.transition = this.transition.bind(this);
    this.getInitialSnapshot = this.getInitialSnapshot.bind(this);
    this.getPersistedSnapshot = this.getPersistedSnapshot.bind(this);
    this.restoreSnapshot = this.restoreSnapshot.bind(this);
    this.start = this.start.bind(this);
    this.root = new StateNode(config, {
      _key: this.id,
      _machine: this
    });
    this.root._initialize();
    formatRouteTransitions(this.root);
    this.states = this.root.states;
    this.events = this.root.events;
    if (!("output" in this.root) && Object.values(this.states).some((state) => state.type === "final" && ("output" in state))) {
      console.warn("Missing `machine.output` declaration (top-level final state with output detected)");
    }
  }
  provide(implementations) {
    const {
      actions,
      guards,
      actors,
      delays
    } = this.implementations;
    return new StateMachine(this.config, {
      actions: {
        ...actions,
        ...implementations.actions
      },
      guards: {
        ...guards,
        ...implementations.guards
      },
      actors: {
        ...actors,
        ...implementations.actors
      },
      delays: {
        ...delays,
        ...implementations.delays
      }
    });
  }
  resolveState(config) {
    const resolvedStateValue = resolveStateValue(this.root, config.value);
    const nodeSet = getAllStateNodes(getStateNodes(this.root, resolvedStateValue));
    return createMachineSnapshot({
      _nodes: [...nodeSet],
      context: config.context || {},
      children: {},
      status: isInFinalState(nodeSet, this.root) ? "done" : config.status || "active",
      output: config.output,
      error: config.error,
      historyValue: config.historyValue
    }, this);
  }
  transition(snapshot, event, actorScope) {
    return macrostep(snapshot, event, actorScope, []).snapshot;
  }
  microstep(snapshot, event, actorScope) {
    return macrostep(snapshot, event, actorScope, []).microsteps.map(([s]) => s);
  }
  getTransitionData(snapshot, event) {
    return transitionNode(this.root, snapshot.value, snapshot, event) || [];
  }
  _getPreInitialState(actorScope, initEvent, internalQueue) {
    const {
      context
    } = this.config;
    const preInitial = createMachineSnapshot({
      context: typeof context !== "function" && context ? context : {},
      _nodes: [this.root],
      children: {},
      status: "active"
    }, this);
    if (typeof context === "function") {
      const assignment = ({
        spawn,
        event,
        self: self2
      }) => context({
        spawn,
        input: event.input,
        self: self2
      });
      return resolveActionsAndContext(preInitial, initEvent, actorScope, [assign(assignment)], internalQueue, undefined);
    }
    return preInitial;
  }
  getInitialSnapshot(actorScope, input) {
    const initEvent = createInitEvent(input);
    const internalQueue = [];
    let snapshot = createMachineSnapshot({
      context: typeof this.config.context !== "function" && this.config.context ? this.config.context : {},
      _nodes: [this.root],
      children: {},
      status: "active"
    }, this);
    try {
      snapshot = this._getPreInitialState(actorScope, initEvent, internalQueue);
      const [nextState] = initialMicrostep(this.root, snapshot, actorScope, initEvent, internalQueue);
      const {
        snapshot: macroState
      } = macrostep(nextState, initEvent, actorScope, internalQueue);
      return macroState;
    } catch (error) {
      return cloneMachineSnapshot(snapshot, {
        status: "error",
        error
      });
    }
  }
  start(snapshot) {
    Object.values(snapshot.children).forEach((child) => {
      if (child.getSnapshot().status === "active") {
        child.start();
      }
    });
  }
  getStateNodeById(stateId) {
    const fullPath = toStatePath(stateId);
    const relativePath = fullPath.slice(1);
    const resolvedStateId = isStateId(fullPath[0]) ? fullPath[0].slice(STATE_IDENTIFIER2.length) : fullPath[0];
    const stateNode = this.idMap.get(resolvedStateId);
    if (!stateNode) {
      throw new Error(`Child state node '#${resolvedStateId}' does not exist on machine '${this.id}'`);
    }
    return getStateNodeByPath(stateNode, relativePath);
  }
  get definition() {
    return this.root.definition;
  }
  toJSON() {
    return this.definition;
  }
  getPersistedSnapshot(snapshot, options) {
    return getPersistedSnapshot(snapshot, options);
  }
  restoreSnapshot(snapshot, _actorScope) {
    const children = {};
    const snapshotChildren = snapshot.children;
    Object.keys(snapshotChildren).forEach((actorId) => {
      const actorData = snapshotChildren[actorId];
      const childState = actorData.snapshot;
      const src = actorData.src;
      const logic = typeof src === "string" ? resolveReferencedActor(this, src) : src;
      if (!logic) {
        return;
      }
      const actorRef = createActor(logic, {
        id: actorId,
        parent: _actorScope.self,
        syncSnapshot: actorData.syncSnapshot,
        snapshot: childState,
        src,
        systemId: actorData.systemId
      });
      children[actorId] = actorRef;
    });
    function resolveHistoryReferencedState(root, referenced) {
      if (referenced instanceof StateNode) {
        return referenced;
      }
      try {
        return root.machine.getStateNodeById(referenced.id);
      } catch {
        {
          console.warn(`Could not resolve StateNode for id: ${referenced.id}`);
        }
      }
    }
    function reviveHistoryValue(root, historyValue) {
      if (!historyValue || typeof historyValue !== "object") {
        return {};
      }
      const revived = {};
      for (const key in historyValue) {
        const arr = historyValue[key];
        for (const item of arr) {
          const resolved = resolveHistoryReferencedState(root, item);
          if (!resolved) {
            continue;
          }
          revived[key] ??= [];
          revived[key].push(resolved);
        }
      }
      return revived;
    }
    const revivedHistoryValue = reviveHistoryValue(this.root, snapshot.historyValue);
    const restoredSnapshot = createMachineSnapshot({
      ...snapshot,
      children,
      _nodes: Array.from(getAllStateNodes(getStateNodes(this.root, snapshot.value))),
      historyValue: revivedHistoryValue
    }, this);
    const seen = new Set;
    function reviveContext(contextPart, children) {
      if (seen.has(contextPart)) {
        return;
      }
      seen.add(contextPart);
      for (const key in contextPart) {
        const value = contextPart[key];
        if (value && typeof value === "object") {
          if ("xstate$$type" in value && value.xstate$$type === $$ACTOR_TYPE) {
            contextPart[key] = children[value.id];
            continue;
          }
          reviveContext(value, children);
        }
      }
    }
    reviveContext(restoredSnapshot.context, children);
    return restoredSnapshot;
  }
}
// ../../node_modules/.bun/xstate@5.33.4/node_modules/xstate/dist/log-d1660d4b.development.esm.js
function resolveEmit(_, snapshot, args, actionParams, {
  event: eventOrExpr
}) {
  const resolvedEvent = typeof eventOrExpr === "function" ? eventOrExpr(args, actionParams) : eventOrExpr;
  return [snapshot, {
    event: resolvedEvent
  }, undefined];
}
function executeEmit(actorScope, {
  event
}) {
  actorScope.defer(() => actorScope.emit(event));
}
function emit(eventOrExpr) {
  if (executingCustomAction) {
    console.warn("Custom actions should not call `emit()` directly, as it is not imperative. See https://stately.ai/docs/actions#built-in-actions for more details.");
  }
  function emit(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  emit.type = "xstate.emit";
  emit.event = eventOrExpr;
  emit.resolve = resolveEmit;
  emit.execute = executeEmit;
  return emit;
}
var SpecialTargets = /* @__PURE__ */ function(SpecialTargets) {
  SpecialTargets["Parent"] = "#_parent";
  SpecialTargets["Internal"] = "#_internal";
  return SpecialTargets;
}({});
function resolveSendTo(actorScope, snapshot, args, actionParams, {
  to,
  event: eventOrExpr,
  id,
  delay
}, extra) {
  const delaysMap = snapshot.machine.implementations.delays;
  if (typeof eventOrExpr === "string") {
    throw new Error(`Only event objects may be used with sendTo; use sendTo({ type: "${eventOrExpr}" }) instead`);
  }
  const resolvedEvent = typeof eventOrExpr === "function" ? eventOrExpr(args, actionParams) : eventOrExpr;
  let resolvedDelay;
  if (typeof delay === "string") {
    const configDelay = delaysMap && delaysMap[delay];
    resolvedDelay = typeof configDelay === "function" ? configDelay(args, actionParams) : configDelay;
  } else {
    resolvedDelay = typeof delay === "function" ? delay(args, actionParams) : delay;
  }
  const resolvedTarget = typeof to === "function" ? to(args, actionParams) : to;
  let targetActorRef;
  if (typeof resolvedTarget === "string") {
    if (resolvedTarget === SpecialTargets.Parent) {
      targetActorRef = actorScope.self._parent;
    } else if (resolvedTarget === SpecialTargets.Internal) {
      targetActorRef = actorScope.self;
    } else if (resolvedTarget.startsWith("#_")) {
      targetActorRef = snapshot.children[resolvedTarget.slice(2)];
    } else {
      targetActorRef = extra.deferredActorIds?.includes(resolvedTarget) ? resolvedTarget : snapshot.children[resolvedTarget];
    }
    if (!targetActorRef) {
      throw new Error(`Unable to send event to actor '${resolvedTarget}' from machine '${snapshot.machine.id}'.`);
    }
  } else {
    targetActorRef = resolvedTarget || actorScope.self;
  }
  return [snapshot, {
    to: targetActorRef,
    targetId: typeof resolvedTarget === "string" ? resolvedTarget : undefined,
    event: resolvedEvent,
    id,
    delay: resolvedDelay
  }, undefined];
}
function retryResolveSendTo(_, snapshot, params) {
  if (typeof params.to === "string") {
    params.to = snapshot.children[params.to];
  }
}
function executeSendTo(actorScope, params) {
  actorScope.defer(() => {
    const {
      to,
      event,
      delay,
      id
    } = params;
    if (typeof delay === "number") {
      actorScope.system.scheduler.schedule(actorScope.self, to, event, delay, id);
      return;
    }
    actorScope.system._relay(actorScope.self, to, event.type === XSTATE_ERROR ? createErrorActorEvent(actorScope.self.id, event.data) : event);
  });
}
function sendTo(to, eventOrExpr, options) {
  if (executingCustomAction) {
    console.warn("Custom actions should not call `sendTo()` directly, as it is not imperative. See https://stately.ai/docs/actions#built-in-actions for more details.");
  }
  function sendTo(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  sendTo.type = "xstate.sendTo";
  sendTo.to = to;
  sendTo.event = eventOrExpr;
  sendTo.id = options?.id;
  sendTo.delay = options?.delay;
  sendTo.resolve = resolveSendTo;
  sendTo.retryResolve = retryResolveSendTo;
  sendTo.execute = executeSendTo;
  return sendTo;
}
function sendParent(event, options) {
  return sendTo(SpecialTargets.Parent, event, options);
}
function resolveEnqueueActions(actorScope, snapshot, args, actionParams, {
  collect
}) {
  const actions = [];
  const enqueue = function enqueue(action) {
    actions.push(action);
  };
  enqueue.assign = (...args) => {
    actions.push(assign(...args));
  };
  enqueue.cancel = (...args) => {
    actions.push(cancel(...args));
  };
  enqueue.raise = (...args) => {
    actions.push(raise(...args));
  };
  enqueue.sendTo = (...args) => {
    actions.push(sendTo(...args));
  };
  enqueue.sendParent = (...args) => {
    actions.push(sendParent(...args));
  };
  enqueue.spawnChild = (...args) => {
    actions.push(spawnChild(...args));
  };
  enqueue.stopChild = (...args) => {
    actions.push(stopChild(...args));
  };
  enqueue.emit = (...args) => {
    actions.push(emit(...args));
  };
  collect({
    context: args.context,
    event: args.event,
    enqueue,
    check: (guard) => evaluateGuard(guard, snapshot.context, args.event, snapshot),
    self: actorScope.self,
    system: actorScope.system
  }, actionParams);
  return [snapshot, undefined, actions];
}
function enqueueActions(collect) {
  function enqueueActions(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  enqueueActions.type = "xstate.enqueueActions";
  enqueueActions.collect = collect;
  enqueueActions.resolve = resolveEnqueueActions;
  return enqueueActions;
}
function resolveLog(_, snapshot, actionArgs, actionParams, {
  value,
  label
}) {
  return [snapshot, {
    value: typeof value === "function" ? value(actionArgs, actionParams) : value,
    label
  }, undefined];
}
function executeLog({
  logger
}, {
  value,
  label
}) {
  if (label) {
    logger(label, value);
  } else {
    logger(value);
  }
}
function log(value = ({
  context,
  event
}) => ({
  context,
  event
}), label) {
  function log(_args, _params) {
    {
      throw new Error(`This isn't supposed to be called`);
    }
  }
  log.type = "xstate.log";
  log.value = value;
  log.label = label;
  log.resolve = resolveLog;
  log.execute = executeLog;
  return log;
}

// ../../node_modules/.bun/xstate@5.33.4/node_modules/xstate/dist/xstate.development.esm.js
function createMachine(config, implementations) {
  return new StateMachine(config, implementations);
}
function createInertActorScope(actorLogic) {
  const self2 = createActor(actorLogic);
  const freshSystem = createSystem(self2, {
    clock: self2.system._clock,
    logger: self2.system._logger
  });
  self2.system = freshSystem;
  const inertActorScope = {
    self: self2,
    defer: () => {},
    id: "",
    logger: () => {},
    sessionId: "",
    stopChild: () => {},
    system: freshSystem,
    emit: () => {},
    actionExecutor: () => {}
  };
  return inertActorScope;
}
function setup({
  schemas,
  actors,
  actions,
  guards,
  delays
}) {
  return {
    assign,
    sendTo,
    raise,
    log,
    cancel,
    stopChild,
    enqueueActions,
    emit,
    spawnChild,
    createStateConfig: (config) => config,
    createAction: (fn) => fn,
    createMachine: (config) => createMachine({
      ...config,
      schemas
    }, {
      actors,
      actions,
      guards,
      delays
    }),
    extend: (extended) => setup({
      schemas,
      actors,
      actions: {
        ...actions,
        ...extended.actions
      },
      guards: {
        ...guards,
        ...extended.guards
      },
      delays: {
        ...delays,
        ...extended.delays
      }
    })
  };
}
function transition(logic, snapshot, event) {
  const executableActions = [];
  const actorScope = createInertActorScope(logic);
  actorScope.actionExecutor = (action) => {
    executableActions.push(action);
  };
  const nextSnapshot = logic.transition(snapshot, event, actorScope);
  return [nextSnapshot, executableActions];
}
function initialTransition(logic, ...[input]) {
  const executableActions = [];
  const actorScope = createInertActorScope(logic);
  actorScope.actionExecutor = (action) => {
    executableActions.push(action);
  };
  const nextSnapshot = logic.getInitialSnapshot(actorScope, input);
  return [nextSnapshot, executableActions];
}

// src/outlines.ts
var outlines = new Map([
  [
    "0",
    {
      advance: 8.31,
      path: "M3.77 10Q2.83 10 2.13 9.66Q1.44 9.32 0.99 8.68Q0.54 8.05 0.33 7.12Q0.11 6.19 0.11 5Q0.11 3.82 0.33 2.89Q0.54 1.95 0.99 1.32Q1.44 0.68 2.13 0.34Q2.83 0 3.77 0Q5.65 0 6.54 1.32Q7.42 2.63 7.42 5Q7.42 7.37 6.54 8.68Q5.65 10 3.77 10M3.77 8.55Q4.76 8.55 5.17 7.83Q5.58 7.12 5.58 5.86L5.58 4.14Q5.58 2.88 5.17 2.17Q4.76 1.45 3.77 1.45Q2.77 1.45 2.36 2.17Q1.95 2.88 1.95 4.14L1.95 5.86Q1.95 7.12 2.36 7.83Q2.77 8.55 3.77 8.55M3.77 5.82Q3.28 5.82 3.10 5.62Q2.91 5.43 2.91 5.15L2.91 4.85Q2.91 4.57 3.10 4.38Q3.28 4.18 3.77 4.18Q4.25 4.18 4.44 4.38Q4.63 4.57 4.63 4.85L4.63 5.15Q4.63 5.43 4.44 5.62Q4.25 5.82 3.77 5.82",
      width: 7.53
    }
  ],
  [
    "1",
    {
      advance: 8.31,
      path: "M7.53 9.83L0.87 9.83L0.87 8.35L3.53 8.35L3.53 1.48L3.41 1.48L1.30 3.98L0.17 3.02L2.56 0.17L5.35 0.17L5.35 8.35L7.53 8.35",
      width: 7.53
    }
  ],
  [
    "2",
    {
      advance: 8.31,
      path: "M7.23 8.31L7.23 9.83L0.42 9.83L0.42 8.14L3.52 5.50Q4.29 4.83 4.67 4.29Q5.04 3.74 5.04 3.12L5.04 2.98Q5.04 2.29 4.65 1.93Q4.27 1.57 3.57 1.57Q2.81 1.57 2.41 1.98Q2.01 2.40 1.83 3.01L0.25 2.41Q0.40 1.94 0.69 1.50Q0.97 1.07 1.39 0.73Q1.81 0.40 2.40 0.20Q2.98 0 3.73 0Q4.50 0 5.10 0.21Q5.71 0.43 6.12 0.81Q6.54 1.19 6.75 1.72Q6.97 2.24 6.97 2.87Q6.97 3.46 6.78 3.96Q6.59 4.46 6.26 4.91Q5.93 5.36 5.48 5.78Q5.03 6.19 4.50 6.61L2.40 8.31",
      width: 7.53
    }
  ],
  [
    "3",
    {
      advance: 8.31,
      path: "M2.42 4.07L3.38 4.07Q4.25 4.07 4.66 3.73Q5.07 3.38 5.07 2.85L5.07 2.76Q5.07 2.16 4.67 1.83Q4.28 1.50 3.59 1.50Q2.92 1.50 2.42 1.80Q1.93 2.11 1.57 2.66L0.39 1.61Q0.64 1.27 0.95 0.98Q1.26 0.68 1.66 0.46Q2.05 0.25 2.53 0.12Q3.02 0 3.64 0Q4.38 0 4.99 0.17Q5.61 0.35 6.05 0.68Q6.48 1.01 6.72 1.48Q6.97 1.94 6.97 2.52Q6.97 2.98 6.81 3.35Q6.66 3.73 6.41 4Q6.15 4.28 5.81 4.46Q5.47 4.64 5.08 4.72L5.08 4.79Q5.51 4.88 5.89 5.06Q6.26 5.25 6.54 5.54Q6.81 5.83 6.98 6.24Q7.15 6.65 7.15 7.16Q7.15 7.80 6.88 8.32Q6.62 8.85 6.14 9.22Q5.66 9.60 4.99 9.80Q4.32 10 3.49 10Q2.80 10 2.26 9.85Q1.72 9.71 1.30 9.46Q0.89 9.21 0.58 8.89Q0.28 8.56 0.04 8.21L1.39 7.17Q1.73 7.76 2.21 8.13Q2.69 8.50 3.52 8.50Q4.35 8.50 4.80 8.12Q5.25 7.74 5.25 7.06L5.25 6.95Q5.25 6.29 4.76 5.93Q4.28 5.58 3.39 5.58L2.42 5.58",
      width: 7.53
    }
  ],
  [
    "4",
    {
      advance: 8.31,
      path: "M6.20 9.83L4.47 9.83L4.47 7.96L0 7.96L0 6.41L3.95 0.17L6.20 0.17L6.20 6.55L7.51 6.55L7.51 7.96L6.20 7.96L6.20 9.83M4.36 1.94L1.48 6.55L4.47 6.55L4.47 1.94",
      width: 7.53
    }
  ],
  [
    "5",
    {
      advance: 8.31,
      path: "M6.79 0.17L6.79 1.75L2.35 1.75L2.12 4.99L2.23 4.99Q2.40 4.68 2.59 4.43Q2.78 4.17 3.04 3.99Q3.30 3.81 3.62 3.71Q3.95 3.61 4.38 3.61Q4.99 3.61 5.53 3.82Q6.07 4.03 6.47 4.42Q6.87 4.81 7.10 5.37Q7.33 5.94 7.33 6.66Q7.33 7.38 7.08 7.99Q6.84 8.60 6.38 9.05Q5.91 9.50 5.24 9.75Q4.57 10 3.70 10Q3.02 10 2.49 9.85Q1.95 9.71 1.55 9.46Q1.15 9.21 0.84 8.89Q0.54 8.56 0.32 8.21L1.63 7.17Q1.80 7.45 2 7.69Q2.20 7.94 2.45 8.12Q2.70 8.30 3.01 8.40Q3.32 8.50 3.73 8.50Q4.56 8.50 4.99 8.05Q5.43 7.60 5.43 6.81L5.43 6.70Q5.43 5.94 4.99 5.51Q4.54 5.08 3.74 5.08Q3.13 5.08 2.75 5.31Q2.37 5.54 2.13 5.80L0.65 5.60L1.01 0.17",
      width: 7.53
    }
  ],
  [
    "6",
    {
      advance: 8.31,
      path: "M3.81 10Q2.96 10 2.31 9.73Q1.65 9.46 1.19 8.97Q0.73 8.48 0.49 7.78Q0.25 7.08 0.25 6.20Q0.25 5.17 0.57 4.25Q0.89 3.32 1.39 2.56Q1.90 1.79 2.52 1.18Q3.14 0.57 3.77 0.17L6.23 0.17Q5.36 0.78 4.67 1.34Q3.99 1.90 3.48 2.48Q2.98 3.06 2.64 3.69Q2.30 4.32 2.13 5.07L2.24 5.10Q2.38 4.82 2.58 4.56Q2.77 4.31 3.04 4.11Q3.31 3.91 3.66 3.79Q4.02 3.67 4.49 3.67Q5.10 3.67 5.62 3.88Q6.15 4.09 6.53 4.48Q6.91 4.88 7.13 5.43Q7.35 5.98 7.35 6.68Q7.35 7.41 7.11 8.02Q6.86 8.63 6.39 9.07Q5.93 9.52 5.27 9.76Q4.61 10 3.81 10M3.80 8.57Q4.63 8.57 5.06 8.14Q5.48 7.70 5.48 6.90L5.48 6.73Q5.48 5.93 5.05 5.50Q4.61 5.07 3.80 5.07Q3.01 5.07 2.56 5.50Q2.12 5.93 2.12 6.73L2.12 6.90Q2.12 7.70 2.55 8.14Q2.98 8.57 3.80 8.57",
      width: 7.53
    }
  ],
  [
    "7",
    {
      advance: 8.31,
      path: "M3.84 9.83L1.93 9.83L5.37 1.65L1.93 1.65L1.93 3.42L0.37 3.42L0.37 0.17L7.17 0.17L7.17 1.75",
      width: 7.53
    }
  ],
  [
    "8",
    {
      advance: 8.31,
      path: "M3.77 10Q2.91 10 2.24 9.79Q1.58 9.57 1.12 9.20Q0.66 8.82 0.43 8.31Q0.19 7.80 0.19 7.19Q0.19 6.23 0.73 5.65Q1.26 5.07 2.13 4.83L2.13 4.72Q1.39 4.46 0.93 3.91Q0.48 3.35 0.48 2.51Q0.48 1.95 0.71 1.49Q0.93 1.02 1.34 0.69Q1.76 0.36 2.37 0.18Q2.98 0 3.77 0Q4.56 0 5.17 0.18Q5.78 0.36 6.19 0.69Q6.61 1.02 6.83 1.49Q7.05 1.95 7.05 2.51Q7.05 3.35 6.60 3.91Q6.15 4.46 5.40 4.72L5.40 4.83Q6.27 5.07 6.81 5.65Q7.34 6.23 7.34 7.19Q7.34 7.80 7.11 8.31Q6.87 8.82 6.41 9.20Q5.96 9.57 5.29 9.79Q4.63 10 3.77 10M3.77 8.59Q4.58 8.59 5.02 8.22Q5.46 7.85 5.46 7.20L5.46 6.93Q5.46 6.26 5.03 5.89Q4.60 5.53 3.77 5.53Q2.94 5.53 2.51 5.89Q2.08 6.26 2.08 6.93L2.08 7.20Q2.08 7.85 2.51 8.22Q2.95 8.59 3.77 8.59M3.77 4.18Q4.53 4.18 4.93 3.84Q5.33 3.49 5.33 2.88L5.33 2.69Q5.33 2.09 4.93 1.75Q4.53 1.41 3.77 1.41Q3.01 1.41 2.60 1.75Q2.20 2.09 2.20 2.69L2.20 2.88Q2.20 3.49 2.60 3.84Q3.01 4.18 3.77 4.18",
      width: 7.53
    }
  ],
  [
    "9",
    {
      advance: 8.31,
      path: "M7.29 3.80Q7.29 4.83 6.97 5.75Q6.65 6.68 6.14 7.44Q5.64 8.21 5.01 8.82Q4.39 9.43 3.77 9.83L1.30 9.83Q2.17 9.22 2.86 8.66Q3.55 8.10 4.05 7.52Q4.56 6.94 4.90 6.31Q5.24 5.68 5.40 4.93L5.29 4.90Q5.15 5.18 4.96 5.44Q4.76 5.71 4.49 5.90Q4.22 6.09 3.87 6.21Q3.52 6.33 3.05 6.33Q2.44 6.33 1.91 6.12Q1.39 5.91 1 5.52Q0.61 5.12 0.39 4.57Q0.18 4.02 0.18 3.32Q0.18 2.59 0.43 1.98Q0.68 1.37 1.14 0.93Q1.61 0.48 2.26 0.24Q2.92 0 3.73 0Q4.57 0 5.23 0.27Q5.89 0.54 6.34 1.03Q6.80 1.52 7.04 2.22Q7.29 2.92 7.29 3.80M3.74 4.93Q4.53 4.93 4.97 4.50Q5.42 4.07 5.42 3.27L5.42 3.10Q5.42 2.30 4.99 1.86Q4.56 1.43 3.74 1.43Q2.91 1.43 2.48 1.86Q2.05 2.30 2.05 3.10L2.05 3.27Q2.05 4.07 2.49 4.50Q2.92 4.93 3.74 4.93",
      width: 7.53
    }
  ],
  [
    "✓",
    {
      advance: 8.28,
      path: "M2.36 10L0 3.31L1.61 2.86L2.51 5.48L3.32 8.07L3.42 8.07L4.33 5.48L6.51 0L8.06 0.54L4.30 10",
      width: 8.06
    }
  ]
]);

// src/glyph.ts
var height = 10;
var icon = 12;
var weight = 1.5;
var svg = "http://www.w3.org/2000/svg";
var draw = (tag, attributes = {}) => {
  const element = document.createElementNS(svg, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  return element;
};
var glyph = (text) => {
  let end = 0;
  const placed = Array.from(text, (char) => outlines.get(char)).filter((outline) => outline !== undefined).map(({ advance, path, width }) => {
    end += advance;
    return { left: end - advance, path, right: end - advance + width };
  });
  const ink = placed.at(-1)?.right ?? 0;
  const width = 2 * Math.round(ink / 2);
  const image = draw("svg", {
    "aria-hidden": "true",
    height,
    viewBox: `0 0 ${width} ${height}`,
    width
  });
  image.append(...placed.map(({ left, path }) => {
    const element = draw("path", {
      transform: `translate(${(left + (width - ink) / 2).toFixed(2)} 0)`
    });
    element.setAttribute("d", path);
    return element;
  }));
  return image;
};
var stroked = (shape) => () => {
  const image = draw("svg", {
    "aria-hidden": "true",
    height: icon,
    viewBox: `0 0 ${icon} ${icon}`,
    width: icon
  });
  const line = draw("path", {
    fill: "none",
    stroke: "currentColor",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "stroke-width": weight
  });
  line.setAttribute("d", shape);
  image.append(line);
  return image;
};
var funnel = stroked("M1 3h10M3 6h6M5 9h2");
var check = stroked("M2 6.5l3 3 5-6.5");
var chain = "M5 7a2 2 0 0 1 0-3l1.5-1.5a2 2 0 0 1 3 3L9 6.5M7 5a2 2 0 0 1 0 3L5.5 9.5a2 2 0 0 1-3-3L3 5.5";
var linked = stroked(chain);
var unlinked = stroked(`${chain}M1.5 10.5l9-9`);
var dock = stroked("M2 2h8v8H2zM9 3L5 7M5 4v3h3");
var more = stroked("M2 6h.01M6 6h.01M10 6h.01");
var pencil = stroked("M2 10l.5-2.5L8 2l2 2-5.5 5.5zM7 3l2 2");
var pop = stroked("M5 2.5H2v7.5h7.5V7M7 2h3v3M10 2L5.5 6.5");
var trash = stroked("M2 3.5h8M4.5 3.5V2h3v1.5M3 3.5l.5 6.5h5l.5-6.5");
var spinner = stroked("M6 1.5a4.5 4.5 0 1 1-4.5 4.5");

// src/machines.ts
var nest = ([head = "", ...rest]) => rest.length === 0 ? head : { [head]: nest(rest) };
var dotted = (value) => typeof value === "string" ? value : Object.entries(value).map(([key, inner]) => `${key}.${dotted(inner ?? "")}`).join(".");
var witness = (value) => value;
var activityOf = (text = "") => text.trim() === "" ? "on it" : text.trim();
var answerable = {
  "agent.reply": "#thread.open.yours.unread",
  "agent.resolve": "#thread.resolved",
  "agent.status": { actions: "say", target: "#thread.open.status" }
};
var thread = setup({
  actions: {
    clear: assign({ activity: undefined }),
    pin: assign(({ event }) => event.type === "user.anchor" ? {
      height: event.height,
      selector: event.selector,
      width: event.width,
      x: event.x,
      y: event.y
    } : {}),
    say: assign(({ event }) => event.type === "agent.status" ? { activity: activityOf(event.text) } : {})
  },
  types: {
    context: witness({ page: "", selector: "", x: 0, y: 0 }),
    events: witness({ type: "delete" }),
    input: witness({ page: "", selector: "", x: 0, y: 0 })
  }
}).createMachine({
  context: ({ input }) => input,
  id: "thread",
  initial: "open",
  on: { "user.anchor": { actions: "pin" } },
  states: {
    deleted: { type: "final" },
    open: {
      initial: "waiting",
      on: {
        delete: "deleted",
        "user.edit": ".waiting.queued",
        "user.reply": ".waiting.queued",
        "user.resolve": "resolved"
      },
      states: {
        status: {
          exit: "clear",
          on: {
            ...answerable,
            "user.edit": "#thread.open.status",
            "user.reply": "#thread.open.status"
          }
        },
        waiting: {
          initial: "queued",
          states: {
            queued: { on: { "agent.read": "read" } },
            read: { on: answerable }
          }
        },
        yours: {
          initial: "unread",
          on: answerable,
          states: {
            read: {},
            unread: { on: { "user.read": "read" } }
          }
        }
      }
    },
    resolved: {
      on: {
        delete: "deleted",
        reopen: "open.yours",
        "user.edit": "open.waiting.queued",
        "user.reply": "open.waiting.queued"
      }
    }
  }
});
var aimed = { actions: "aim", target: "composing" };
var layer = setup({
  actions: {
    aim: assign({ aim: ({ event }) => event.type === "release" ? event.aim : undefined }),
    ask: assign({
      menuFor: ({ event }) => event.type === "actions.toggle" ? event.index : undefined
    }),
    choose: assign({ selected: ({ event }) => event.type === "select" ? event.id : undefined })
  },
  guards: {
    same: ({ context, event }) => event.type === "actions.toggle" && event.index === context.menuFor
  },
  types: {
    context: witness({}),
    events: witness({ type: "close" })
  }
}).createMachine({
  context: {},
  id: "layer",
  states: {
    actions: {
      initial: "closed",
      states: {
        closed: { on: { "actions.toggle": { actions: "ask", target: "open" } } },
        open: {
          on: {
            "actions.close": "closed",
            "actions.toggle": [{ guard: "same", target: "closed" }, { actions: "ask" }],
            close: "closed",
            deselect: "closed",
            "menu.toggle": "closed",
            restore: "closed",
            select: "closed"
          }
        }
      }
    },
    link: {
      initial: "static",
      states: {
        local: { on: { "link.static": "static", "link.toggle": "server" } },
        server: { on: { "link.static": "static", "link.toggle": "local" } },
        static: { on: { "link.server": "server" } }
      }
    },
    menu: {
      initial: "closed",
      states: {
        closed: { on: { "menu.toggle": "open" } },
        open: {
          on: {
            "actions.toggle": "closed",
            close: "closed",
            "menu.close": "closed",
            "menu.toggle": "closed",
            restore: "closed"
          }
        }
      }
    },
    panel: {
      initial: "closed",
      states: {
        closed: { on: { select: { actions: "choose", target: "open" } } },
        open: {
          on: {
            close: { actions: "choose", target: "closed" },
            deselect: { actions: "choose" },
            pop: "pip",
            select: { actions: "choose" }
          }
        },
        parked: {
          on: {
            close: { actions: "choose", target: "closed" },
            deselect: { actions: "choose" },
            dock: "open",
            pop: "pip",
            select: { actions: "choose" }
          }
        },
        pip: {
          on: {
            close: { actions: "choose", target: "closed" },
            deselect: { actions: "choose" },
            dock: "open",
            restore: "parked",
            select: { actions: "choose" }
          }
        }
      }
    },
    pointer: {
      initial: "idle",
      states: {
        boxing: { on: { release: aimed, restore: "picking" } },
        composing: { on: { cancel: "idle", pick: "picking", send: "idle" } },
        dragging: { on: { release: "idle", restore: "idle" } },
        idle: { on: { pick: "picking", press: "pressing" } },
        marking: { on: { move: "boxing", release: aimed, restore: "picking" } },
        picking: { on: { cancel: "idle", pick: "idle", press: "marking" } },
        pressing: { on: { move: "dragging", release: "idle", restore: "idle" } }
      }
    },
    resolved: {
      initial: "hidden",
      states: {
        hidden: { on: { "resolved.toggle": "shown" } },
        shown: { on: { "resolved.toggle": "hidden" } }
      }
    },
    scope: {
      initial: "page",
      states: {
        all: { on: { "scope.page": "page" } },
        page: { on: { "scope.all": "all" } }
      }
    }
  },
  type: "parallel"
});
var draft = createMachine({
  id: "draft",
  initial: "empty",
  states: {
    drafting: { on: { clear: "empty", send: "sending", type: "drafting" } },
    empty: { on: { type: "drafting" } },
    failed: { on: { clear: "empty", send: "sending", type: "drafting" } },
    sending: { on: { ack: "empty", fail: "failed" } }
  }
});
var BACKOFF_MS = 1000;
var socket = createMachine({
  id: "socket",
  initial: "connecting",
  states: {
    backoff: { after: { [BACKOFF_MS]: "connecting" } },
    connecting: { on: { close: "backoff", open: "live" } },
    live: { on: { close: "backoff" } }
  }
});

// src/shot.ts
var idle = new Set([
  "HUD-LINK",
  "LINK",
  "META",
  "NOSCRIPT",
  "SCRIPT",
  "SOURCE",
  "STYLE",
  "TEMPLATE",
  "TITLE"
]);
var transparent = new Set(["", "rgba(0, 0, 0, 0)", "transparent"]);
var quoted = /^"(?<text>.*)"$/su;
var woff2 = /url\(["']?(?<text>[^"')]+)["']?\)\s*format\(["']?woff2/u;
var anyFont = /url\(["']?(?<text>[^"')]+)["']?\)/u;
var backdrop = /url\("?(?<text>[^")]+)"?\)/u;
var found = (pattern, text) => pattern.exec(text)?.groups?.["text"];
var toData = async (url) => {
  const response = await fetch(url);
  const blob = await response.blob();
  return new Promise((done) => {
    const reader = new FileReader;
    reader.addEventListener("loadend", () => {
      done(typeof reader.result === "string" ? reader.result : "");
    });
    reader.readAsDataURL(blob);
  });
};
var applied = async (url, apply) => {
  try {
    apply(await toData(url));
  } catch {}
};
var styleOf = (computed) => [...computed].map((name) => `${name}:${computed.getPropertyValue(name)};`).join("");
var inline = (job, url, apply) => {
  if (url !== "" && !url.startsWith("data:")) {
    job.tasks.push(applied(url, apply));
  }
};
var fixed = (source, computed) => {
  if (computed.position !== "fixed") {
    return "";
  }
  const { left, top } = source.getBoundingClientRect();
  return `position:absolute;left:${left + scrollX}px;top:${top + scrollY}px;right:auto;bottom:auto;margin:0;transform:none;`;
};
var hollow = (source) => source instanceof HTMLIFrameElement || source instanceof HTMLVideoElement;
var shell = (source) => {
  if (source instanceof HTMLCanvasElement) {
    const image = document.createElement("img");
    try {
      image.src = source.toDataURL();
    } catch {}
    return image;
  }
  const copy = hollow(source) ? document.createElement("div") : document.createElementNS(source.namespaceURI, source.localName);
  for (const { name, value } of source.attributes) {
    copy.setAttribute(name, value);
  }
  return copy;
};
var typed = (source, copy) => {
  if (source instanceof HTMLInputElement) {
    copy.setAttribute("value", source.value);
    copy.toggleAttribute("checked", source.checked);
  } else if (source instanceof HTMLTextAreaElement) {
    copy.textContent = source.value;
  } else if (source instanceof HTMLOptionElement) {
    copy.toggleAttribute("selected", source.selected);
  }
};
var pictures = (job, source, copy) => {
  if (source instanceof HTMLImageElement) {
    copy.removeAttribute("srcset");
    copy.removeAttribute("sizes");
    inline(job, source.currentSrc || source.src, (data) => {
      copy.setAttribute("src", data);
    });
  }
  inline(job, found(backdrop, getComputedStyle(source).backgroundImage) ?? "", (data) => {
    copy.setAttribute("style", `${copy.getAttribute("style")};background-image:url("${data}")`);
  });
};
var pseudo = (source, which) => {
  const computed = getComputedStyle(source, which);
  const words = found(quoted, computed.content);
  if (words === undefined) {
    return [];
  }
  const span = document.createElement("span");
  span.setAttribute("style", styleOf(computed));
  span.textContent = words;
  return [span];
};
var scrolled = (source, copy, children) => {
  const { scrollLeft, scrollTop } = source;
  if (scrollLeft === 0 && scrollTop === 0) {
    copy.append(...children);
    return;
  }
  const shifter = document.createElement("div");
  shifter.setAttribute("style", `transform:translate(${-scrollLeft}px,${-scrollTop}px)`);
  shifter.append(...children);
  copy.append(shifter);
};
var twin = (node, job) => {
  if (node instanceof Text) {
    return [document.createTextNode(node.data)];
  }
  if (!(node instanceof Element) || idle.has(node.tagName)) {
    return [];
  }
  const computed = getComputedStyle(node);
  const copy = shell(node);
  copy.setAttribute("style", styleOf(computed) + fixed(node, computed));
  for (const family of computed.fontFamily.split(",")) {
    job.families.add(family.replaceAll(/["']/gu, "").trim());
  }
  typed(node, copy);
  pictures(job, node, copy);
  if (!(node instanceof HTMLCanvasElement || node instanceof HTMLTextAreaElement || hollow(node))) {
    scrolled(node, copy, [
      ...pseudo(node, "::before"),
      ...[...node.childNodes].flatMap((child) => twin(child, job)),
      ...pseudo(node, "::after")
    ]);
  }
  return [copy];
};
var fetched = async (href) => {
  const sheet = new CSSStyleSheet;
  const response = await fetch(href);
  await sheet.replace(await response.text());
  return [...sheet.cssRules];
};
var rulesOf = async (sheet) => {
  try {
    return [...sheet.cssRules];
  } catch {
    const [outcome] = await Promise.allSettled([fetched(sheet.href ?? "")]);
    return outcome.status === "fulfilled" ? outcome.value : [];
  }
};
var unquote = (value) => value.replaceAll(/["']/gu, "").trim();
var facesOf = async (sheet) => {
  const rules = await rulesOf(sheet);
  return rules.flatMap((rule) => rule instanceof CSSFontFaceRule ? [[rule, sheet.href ?? location.href]] : []);
};
var faceCss = async ([{ style }, base]) => {
  const source = style.getPropertyValue("src");
  const url = found(woff2, source) ?? found(anyFont, source) ?? "";
  const { href } = new URL(url, base);
  const data = await toData(href);
  return `@font-face{font-family:${style.getPropertyValue("font-family")};font-weight:${style.getPropertyValue("font-weight") || "normal"};font-style:${style.getPropertyValue("font-style") || "normal"};src:url(${data});}`;
};
var fonts = async (families) => {
  const sheets = await Promise.all([...document.styleSheets].map(async (sheet) => facesOf(sheet)));
  const used = sheets.flat().filter(([{ style }]) => families.has(unquote(style.getPropertyValue("font-family"))));
  const settled = await Promise.allSettled(used.map(async (face) => faceCss(face)));
  return settled.flatMap((outcome) => outcome.status === "fulfilled" ? [outcome.value] : []).join("");
};
var colour = () => [document.documentElement, document.body].map((element) => getComputedStyle(element).backgroundColor).find((value) => !transparent.has(value)) ?? "#fff";
var sheetOf = (tree, css) => {
  const page = document.createElement("div");
  const width = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const height = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  const style = document.createElement("style");
  style.textContent = css;
  page.setAttribute("style", `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:${colour()}`);
  page.append(style, ...tree);
  const serializer = new XMLSerializer;
  return `<foreignObject x="0" y="0" width="${width}" height="${height}">${serializer.serializeToString(page)}</foreignObject>`;
};
var decode = async (source) => {
  const image = new Image;
  const loaded = new Promise((done, fail) => {
    image.addEventListener("load", done, { once: true });
    image.addEventListener("error", fail, { once: true });
  });
  image.src = source;
  await loaded;
  return image;
};
var paint = async (rect, scale = devicePixelRatio) => {
  const job = { families: new Set, tasks: [] };
  const tree = twin(document.body, job);
  const css = await fonts(job.families);
  await Promise.all(job.tasks);
  const [width, height] = [Math.round(rect.width), Math.round(rect.height)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="${rect.left + scrollX} ${rect.top + scrollY} ${width} ${height}">${sheetOf(tree, css)}</svg>`;
  const image = await decode(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = Object.assign(document.createElement("canvas"), {
    height: Math.round(height * scale),
    width: Math.round(width * scale)
  });
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png");
};

// src/style.ts
var css = `
:host {
  all: initial;
  --accent: var(--hud-accent, #8fb3e8);
  --bg: var(--hud-bg, #07080a);
  --danger: var(--hud-danger, #e5484d);
  --fg: var(--hud-fg, #c9ccd1);
  --line: var(--hud-line, #1d2025);
  --muted: var(--hud-muted, #6b7079);
  color: var(--fg);
  font: 12px/1.5 var(--hud-font, ui-sans-serif, system-ui, sans-serif);
  left: 0;
  position: absolute;
  top: 0;
  z-index: 2147483647;
}
[hidden] { display: none !important; }
button, textarea { background: none; border: 0; color: inherit; font: inherit; padding: 0; }
button { cursor: pointer; }
#pins { inset: 0; overflow: clip; pointer-events: none; position: fixed; }
#pins button {
  align-items: center;
  background: var(--accent);
  border: 1px solid var(--bg);
  border-radius: 10px;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.5);
  box-sizing: border-box;
  color: var(--bg);
  cursor: grab;
  display: flex;
  height: 20px;
  justify-content: center;
  min-width: 20px;
  padding: 0 5px;
  pointer-events: auto;
  position: absolute;
  transform: translate(-50%, -50%);
}
#pins svg { fill: currentColor; flex: none; }
#pins [data-status="resolved"] { opacity: 0.35; padding: 0; }
#pins [data-on="true"] { outline: 1px solid var(--accent); outline-offset: 2px; }
#pins [data-drag="true"] { cursor: grabbing; pointer-events: none; }
#pins [data-draft="true"] { background: var(--bg); border-color: var(--accent); color: var(--accent); pointer-events: none; }
#pins [data-frame] { border: 1px dashed var(--accent); bottom: 50%; box-sizing: border-box; pointer-events: none; position: absolute; right: 50%; }
#pins [data-unread="true"]::after { background: var(--bg); border: 2px solid var(--accent); border-radius: 50%; content: ""; height: 6px; position: absolute; right: -3px; top: -3px; width: 6px; }
textarea[data-failed="true"] { border-color: var(--danger); }
#box {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border: 1px solid var(--accent);
  pointer-events: none;
  position: fixed;
}
#compose, aside { background: var(--bg); border: 1px solid var(--line); box-sizing: border-box; position: fixed; }
#compose { border-radius: 6px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.5); padding: 8px; width: 260px; }
aside { border-width: 0 0 0 1px; bottom: 0; overflow: auto; right: 0; top: 0; width: 320px; }
aside > header { align-items: center; background: var(--bg); border-bottom: 1px solid var(--line); color: var(--muted); display: flex; gap: 8px; padding: 10px 12px; position: sticky; top: 0; z-index: 1; }
aside > header > span { flex: 1; }
#filter { position: relative; }
#filter > button, #link > button, #pip > button { display: block; padding: 2px; }
#link > button[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
[role="menu"] { background: var(--bg); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.5); box-sizing: border-box; color: var(--fg); display: block; min-width: 160px; padding: 4px 0; position: absolute; right: 0; top: 100%; z-index: 2; }
[role="menu"] button, [role="menu"] label { align-items: center; display: flex; font-size: 12px; gap: 8px; justify-content: space-between; margin: 0; padding: 4px 12px; text-align: left; width: 100%; box-sizing: border-box; }
[role="menu"] label { cursor: pointer; justify-content: flex-start; }
[role="menu"] hr { border: 0; border-top: 1px solid var(--line); margin: 4px 0; }
[role="menu"] button:hover, [role="menu"] label:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); }
[role="menu"] input { accent-color: var(--accent); margin: 0; }
[role="menu"] [role="menuitem"] { justify-content: flex-start; }
[role="menu"] [data-danger="true"], [role="menu"] [data-danger="true"]:hover { color: var(--danger); }
[data-menu="actions"] { position: relative; }
section article { margin-bottom: 6px; }
section article > div { align-items: center; display: flex; gap: 4px; margin-bottom: 4px; }
section article > div > b { margin: 0; }
section article > div > time { color: var(--muted); flex: 1; }
section article > div button { align-items: center; border-radius: 4px; display: flex; font-size: 14px; height: 24px; justify-content: center; margin: 0; width: 24px; }
section article > div button:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); }
section article p { margin: 0; }
:focus-visible { outline: 1px solid var(--accent); }
section { border-bottom: 1px solid var(--line); cursor: pointer; padding: 10px 12px; }
section[data-on="true"] { box-shadow: inset 2px 0 var(--accent); cursor: auto; }
section[data-status="resolved"] { opacity: 0.5; }
section header { color: var(--muted); margin-bottom: 6px; }
section a { display: block; margin-bottom: 6px; }
#compose img, section img { border: 1px solid var(--line); border-radius: 4px; box-sizing: border-box; display: block; margin-bottom: 6px; }
#compose img { height: 124px; object-fit: contain; width: 100%; }
section img { max-width: 100%; }
p { margin: 0 0 6px; white-space: pre-wrap; }
b { color: var(--muted); font-weight: 400; margin-right: 6px; }
textarea { border: 1px solid var(--line); border-radius: 4px; box-sizing: border-box; cursor: text; display: block; outline: 0; padding: 6px; resize: vertical; width: 100%; }
textarea:focus { border-color: var(--accent); }
section button, small { color: var(--muted); display: block; font-size: 11px; margin-top: 4px; }
section div { display: flex; flex-wrap: wrap; gap: 0 12px; }
section > p > svg { animation: spin 1s linear infinite; margin-right: 4px; vertical-align: -2px; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { section > p > svg { animation: none; } }
button:hover { color: var(--fg); }
`;

// src/mount.ts
var dragSlop = 3;
var composeHeight = 100;
var composeWidth = 268;
var shotHeight = 124;
var settleTime = 1500;
var whole = 100;
var editableTags = new Set(["INPUT", "SELECT", "TEXTAREA"]);
var hudVariables = [
  "--hud-accent",
  "--hud-bg",
  "--hud-danger",
  "--hud-fg",
  "--hud-font",
  "--hud-line",
  "--hud-muted"
];
var queued = "open.waiting.queued";
var shotKey = "hud:shot:compose";
var inspectKey = "hud:inspect:compose";
var recalled = JSON.parse;
var STATUS_WORDS = 4;
var parse = JSON.parse;
var create = (tag, properties = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};
var emit2 = (layer, name, detail) => layer.host.dispatchEvent(new CustomEvent(`hud:${name}`, { bubbles: true, cancelable: true, composed: true, detail }));
var gather = (target, point, rect) => {
  const state = {};
  target.dispatchEvent(new CustomEvent("hud:context", {
    bubbles: true,
    composed: true,
    detail: {
      attach: (next) => {
        Object.assign(state, next);
      },
      point,
      ...rect && { rect }
    }
  }));
  return Object.keys(state).length > 0 ? state : undefined;
};
var pointAt = (element, { x, y }) => {
  const { height, left, top, width } = element.getBoundingClientRect();
  return { x: left + width * x / whole, y: top + height * y / whole };
};
var aimAt = (layer, target, { point, rect }) => {
  const state = gather(target, point, rect);
  layer.inspect = state;
  sessionStorage.removeItem(inspectKey);
  if (state) {
    try {
      sessionStorage.setItem(inspectKey, JSON.stringify(state));
    } catch {}
  }
};
var kept = (layer) => layer.inspect ?? recalled(sessionStorage.getItem(inspectKey) ?? "null") ?? undefined;
var moveTo = (element, left, top) => {
  Object.assign(element.style, { left: `${left}px`, top: `${top}px` });
};
var origin = (layer) => placeOf(layer.pins, { x: 0, y: 0 });
var isElement = (target) => Reflect.get(new Object(target), "nodeType") === 1;
var isHTML = (target) => isElement(target) && ("isContentEditable" in target);
var isEditable = (target) => isHTML(target) && (target.isContentEditable || editableTags.has(target.tagName));
var recall = (key) => parse(sessionStorage.getItem(key) ?? "null") ?? undefined;
var revive = (make, key) => {
  try {
    return make(recall(key));
  } catch {
    return make();
  }
};
var inMode = (layer, ...modes) => modes.some((pointer) => layer.actor.getSnapshot().matches({ pointer }));
var selected = (layer) => layer.actor.getSnapshot().context.selected;
var step = (key, type) => {
  const actor = revive((snapshot) => createActor(draft, { snapshot }), `hud:draft:${key}`);
  actor.start();
  actor.send({ type });
  sessionStorage.setItem(`hud:draft:${key}`, JSON.stringify(actor.getPersistedSnapshot()));
  actor.stop();
};
var wipe = (key) => {
  for (const kind of ["draft", "inspect", "shot", "text"]) {
    sessionStorage.removeItem(`hud:${kind}:${key}`);
  }
};
var acknowledge = (key, area, sent) => {
  step(key, sent ? "ack" : "fail");
  area.dataset["failed"] = String(!sent);
  if (!sent) {
    return;
  }
  area.value = "";
  wipe(key);
};
var deliver = (key, area, submit) => {
  const text = area.value.trim();
  if (text === "") {
    return;
  }
  step(key, "send");
  acknowledge(key, area, submit(text));
};
var field = (key, placeholder, { cancel, initial = "", submit }) => {
  const area = create("textarea", {
    placeholder,
    rows: 2,
    value: sessionStorage.getItem(`hud:text:${key}`) ?? initial
  });
  area.addEventListener("input", () => {
    step(key, "type");
    sessionStorage.setItem(`hud:text:${key}`, area.value);
    area.dataset["failed"] = "false";
  });
  area.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      cancel?.();
    }
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }
    event.preventDefault();
    deliver(key, area, submit);
  });
  return area;
};
var pinButton = (label) => {
  const button = create("button", {}, glyph(label));
  button.setAttribute("aria-label", label);
  return button;
};
var boxFrame = () => {
  const frame = create("span");
  frame.dataset["frame"] = "true";
  return frame;
};
var clipped = (node, at) => {
  if (!node) {
    return false;
  }
  const start = placeOf(node, { x: 0, y: 0 });
  const end = placeOf(node, { x: whole, y: whole });
  const { overflowX, overflowY } = getComputedStyle(node);
  return !/^(?:visible)*$/u.test(overflowX + overflowY) && (at.left < start.left || at.left > end.left || at.top < start.top || at.top > end.top) || clipped(node.parentElement, at);
};
var corner = ({ height = 0, width = 0, x, y }) => ({ x: x + width, y: y + height });
var placePin = ([pin, anchor], { left, top }) => {
  const element = resolve(anchor.selector);
  const at = element && visible(element) ? placeOf(element, corner(anchor)) : undefined;
  pin.hidden = !at || clipped(element, at);
  if (!element || !at || pin.hidden) {
    return;
  }
  moveTo(pin, Math.round(at.left - left), Math.round(at.top - top));
  const start = placeOf(element, anchor);
  Object.assign(pin.querySelector(":scope > [data-frame]")?.style ?? {}, {
    height: `${at.top - start.top}px`,
    width: `${at.left - start.left}px`
  });
};
var pixels = (length) => Number(length.replace("px", ""));
var follow = ({ compose, ghost, shot }) => {
  if (compose && ghost?.hidden === false) {
    moveTo(compose, Math.min(pixels(ghost.style.left), innerWidth - composeWidth), Math.min(pixels(ghost.style.top), innerHeight - composeHeight - (shot === undefined ? 0 : shotHeight)));
  }
};
var place = (layer) => {
  const offset = origin(layer);
  for (const entry of layer.placed) {
    placePin(entry, offset);
  }
  follow(layer);
};
var drag = (layer, down, [pin, thread2]) => {
  const controller = new AbortController;
  const { signal } = controller;
  let hasMoved = false;
  document.addEventListener("pointermove", (event) => {
    const travel = Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY);
    if (!hasMoved && travel > dragSlop) {
      hasMoved = true;
      layer.actor.send({ type: "move" });
    }
    pin.dataset["drag"] = String(hasMoved);
    const { left, top } = origin(layer);
    moveTo(pin, event.clientX + scrollX - left, event.clientY + scrollY - top);
  }, { signal });
  document.addEventListener("pointerup", (event) => {
    const target = hasMoved ? document.elementFromPoint(event.clientX, event.clientY) : undefined;
    controller.abort();
    layer.actor.send({ type: "release" });
    pin.dataset["drag"] = "false";
    if (target && !layer.host.contains(target)) {
      emit2(layer, "anchor", {
        id: thread2.id,
        inspect: gather(target, { x: event.clientX, y: event.clientY }),
        selector: selectorFor(target),
        ...pinOf(target, event.clientX, event.clientY)
      });
    }
    place(layer);
  }, { signal });
};
var unread = (thread2) => thread2.state === "open.yours.unread";
var marked = (layer, element, thread2) => {
  Object.assign(element.dataset, {
    id: thread2.id,
    on: String(thread2.id === selected(layer)),
    status: thread2.status,
    unread: String(unread(thread2))
  });
  return element;
};
var editor = (layer, thread2, [message, index]) => {
  const key = `edit:${thread2.id}:${index}`;
  const finish = () => {
    layer.editing = undefined;
    layer.fields.delete(key);
    layer.refresh();
  };
  const area = layer.fields.get(key) ?? field(key, "edit", {
    cancel: () => {
      wipe(key);
      finish();
    },
    initial: message.text,
    submit: (text) => {
      const sent = emit2(layer, "edit", { id: thread2.id, index, text });
      if (sent) {
        finish();
      }
      return sent;
    }
  });
  layer.fields.set(key, area);
  return create("p", {}, area);
};
var touch = (layer, event) => {
  layer.actor.send(event);
  layer.refresh();
};
var day = 86400000;
var hour = 3600000;
var minute = 60000;
var timeUnits = [
  ["d", day],
  ["h", hour],
  ["m", minute]
];
var ago = (at) => {
  const elapsed = Date.now() - Date.parse(at);
  const found = timeUnits.find(([, size]) => elapsed >= size);
  return found ? `${Math.floor(elapsed / found[1])}${found[0]}` : "now";
};
var iconButton = (name, image, onclick) => {
  const button = create("button", { onclick, title: name }, image);
  button.setAttribute("aria-label", name);
  return button;
};
var actionItem = (name, image, onclick) => {
  const item = create("button", { onclick }, image, create("span", { textContent: name }));
  item.setAttribute("role", "menuitem");
  return item;
};
var actionsPopover = (layer, thread2, [message, index]) => {
  const remove = actionItem("Delete thread", trash(), () => {
    emit2(layer, "delete", { id: thread2.id });
    touch(layer, { type: "actions.close" });
  });
  remove.dataset["danger"] = "true";
  const popover = create("div", {
    onclick: (event) => {
      event.stopPropagation();
    }
  }, ...message.author === "user" ? [
    actionItem("Edit", pencil(), () => {
      layer.editing = { id: thread2.id, index };
      touch(layer, { type: "actions.close" });
    })
  ] : [], ...index === 0 ? [remove] : []);
  popover.setAttribute("role", "menu");
  return popover;
};
var actionsMenu = (layer, thread2, entry) => {
  const snapshot = layer.actor.getSnapshot();
  const [, index] = entry;
  const open = snapshot.matches({ actions: "open" }) && snapshot.context.menuFor === index;
  const button = iconButton("more", more(), (event) => {
    event.stopPropagation();
    touch(layer, { index, type: "actions.toggle" });
  });
  button.dataset["focus"] = `actions.${index}`;
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-haspopup", "menu");
  const wrapper = create("div", {}, button, ...open ? [actionsPopover(layer, thread2, entry)] : []);
  wrapper.dataset["menu"] = "actions";
  return wrapper;
};
var resolveButton = (layer, { id, status }) => {
  const reopen = status === "resolved";
  return iconButton(reopen ? "Reopen" : "Resolve", check(), () => {
    emit2(layer, reopen ? "reopen" : "resolve", { id });
  });
};
var header = (layer, thread2, entry) => {
  const [message, index] = entry;
  const close = create("button", { textContent: "×", title: "close" });
  close.dataset["id"] = "";
  const tools = thread2.id !== selected(layer) || index > 0 && message.author !== "user" ? [] : [
    ...index === 0 ? [resolveButton(layer, thread2)] : [],
    actionsMenu(layer, thread2, entry),
    ...index === 0 ? [close] : []
  ];
  return create("div", {}, create("b", { textContent: message.author }), create("time", { textContent: ago(message.at), title: message.at }), ...tools);
};
var renderMessage = (layer, thread2, [message, index]) => {
  const mine = message.author === "user";
  const latest = index === thread2.messages.findLastIndex(({ author }) => author === "user");
  const receipt = thread2.state === queued ? "queued" : "read";
  const body = layer.editing?.id === thread2.id && layer.editing.index === index ? editor(layer, thread2, [message, index]) : create("p", {}, message.text, ...message.edited === undefined ? [] : [create("small", { textContent: "edited", title: message.edited })], ...mine && latest ? [create("small", { textContent: receipt })] : []);
  return create("article", {}, header(layer, thread2, [message, index]), body);
};
var shotOf = ({ shot }) => shot === undefined ? [] : [
  create("a", { href: shot, rel: "noopener", target: "_blank" }, create("img", { alt: "screenshot of the box", src: shot }))
];
var statusLine = (text) => create("p", { title: text }, spinner(), `agent · ${text.trim().split(/\s+/u).slice(0, STATUS_WORDS).join(" ")}…`);
var renderThread = (layer, thread2, label) => {
  const key = `reply:${thread2.id}`;
  const reply = layer.fields.get(key) ?? field(key, "reply", { submit: (text) => emit2(layer, "reply", { id: thread2.id, text }) });
  layer.fields.set(key, reply);
  const messages = thread2.messages.map((message, index) => renderMessage(layer, thread2, [message, index]));
  const status = thread2.state === "open.status" ? [statusLine(thread2.activity ?? "on it")] : [];
  return marked(layer, create("section", {}, create("header", { textContent: label }), ...shotOf(thread2), ...messages, ...status, ...thread2.status === "open" ? [create("div", {}, reply)] : []), thread2);
};
var viewOf = (layer) => {
  const snapshot = layer.actor.getSnapshot();
  return {
    resolved: snapshot.matches({ resolved: "shown" }) ? "shown" : "hidden",
    scope: snapshot.matches({ scope: "all" }) ? "all" : "page"
  };
};
var isOpen = ({ status }) => status === "open";
var order = (layer) => {
  const { resolved, scope } = viewOf(layer);
  const away = ({ page }) => Number(page !== layer.page);
  return {
    label: (thread2) => isOpen(thread2) ? String(layer.threads.filter((other) => other.page === thread2.page && isOpen(other)).indexOf(thread2) + 1) : "✓",
    ordered: layer.threads.filter((thread2) => (resolved === "shown" || isOpen(thread2)) && (scope === "all" || !away(thread2))).toSorted((left, right) => away(left) - away(right) || left.page.localeCompare(right.page) || Number(!isOpen(left)) - Number(!isOpen(right)))
  };
};
var dropHidden = (layer, ordered) => {
  const id = selected(layer);
  if (layer.threads.some((thread2) => thread2.id === id) && ordered.every((thread2) => thread2.id !== id)) {
    layer.actor.send({ type: "deselect" });
  }
};
var menuItem = (layer, scope, text) => {
  const on = viewOf(layer).scope === scope;
  const item = create("button", {
    onclick: () => {
      touch(layer, { type: `scope.${scope}` });
    }
  }, create("span", { textContent: text }), create("span", { textContent: on ? "✓" : "" }));
  item.dataset["focus"] = `scope.${scope}`;
  item.setAttribute("aria-checked", String(on));
  item.setAttribute("role", "menuitemradio");
  return item;
};
var resolvedItem = (layer) => {
  const tick = create("input", {
    checked: viewOf(layer).resolved === "shown",
    onchange: () => {
      touch(layer, { type: "resolved.toggle" });
    },
    type: "checkbox"
  });
  tick.dataset["focus"] = "resolved.toggle";
  return create("label", {}, tick, "Show resolved");
};
var popover = (layer) => {
  const menu = create("div", { id: "menu" }, menuItem(layer, "page", "This page"), menuItem(layer, "all", "All pages"), create("hr"), resolvedItem(layer));
  menu.setAttribute("role", "menu");
  return menu;
};
var filterMenu = (layer) => {
  const open = layer.actor.getSnapshot().matches({ menu: "open" });
  const button = create("button", {
    onclick: () => {
      touch(layer, { type: "menu.toggle" });
    }
  }, funnel());
  button.dataset["focus"] = "menu.toggle";
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-label", "filter");
  return create("div", { id: "filter" }, button, ...open ? [popover(layer)] : []);
};
var floatButton = (layer) => {
  if (!("documentPictureInPicture" in globalThis)) {
    return [];
  }
  const label = layer.actor.getSnapshot().matches({ panel: "pip" }) ? "dock" : "pop out";
  const button = create("button", {
    onclick: () => {
      layer.pop();
    },
    title: layer.actor.getSnapshot().matches({ panel: "parked" }) ? "click anywhere to pop back out" : label
  }, label === "dock" ? dock() : pop());
  button.dataset["focus"] = "pip.toggle";
  button.setAttribute("aria-label", label);
  return [create("div", { id: "pip" }, button)];
};
var linkOf = (layer) => {
  const snapshot = layer.actor.getSnapshot();
  if (snapshot.matches({ link: "static" })) {
    return "static";
  }
  return snapshot.matches({ link: "local" }) ? "local" : "server";
};
var linkButton = (layer) => {
  const link = linkOf(layer);
  if (link === "static") {
    return [];
  }
  const local = link === "local";
  const button = create("button", {
    onclick: () => {
      touch(layer, { type: "link.toggle" });
    },
    title: local ? "local only: click to reconnect" : "connected: click to go local only"
  }, local ? unlinked() : linked());
  button.dataset["focus"] = "link.toggle";
  button.setAttribute("aria-label", local ? "local only" : "connected");
  button.setAttribute("aria-pressed", String(local));
  return [create("div", { id: "link" }, button)];
};
var renderPanel = (layer, { label, ordered }) => {
  const close = create("button", { textContent: "×", title: "close" });
  close.dataset["id"] = "";
  const all = viewOf(layer).scope === "all";
  layer.panel.hidden = layer.actor.getSnapshot().matches({ panel: "closed" });
  layer.panel.replaceChildren(create("header", {}, create("span", { textContent: all ? "All pages" : "This page" }), filterMenu(layer), ...linkButton(layer), ...floatButton(layer), close), ...ordered.map((thread2) => renderThread(layer, thread2, `${all ? `${thread2.page} · ` : ""}${label(thread2)} ${thread2.status}${unread(thread2) ? " · unread" : ""}`)));
};
var makePin = (layer, thread2, label) => {
  const button = pinButton(label);
  button.addEventListener("pointerdown", (event) => {
    if (!inMode(layer, "idle")) {
      return;
    }
    layer.actor.send({ type: "press" });
    drag(layer, event, [button, thread2]);
  });
  return marked(layer, button, thread2);
};
var readShown = (layer) => {
  const shown = layer.threads.find(({ id }) => id === selected(layer));
  if (shown !== undefined && unread(shown) && layer.panel.hidden === false) {
    emit2(layer, "read", { id: shown.id });
  }
};
var pinsOf = (layer, sorted) => {
  const { aim } = layer.actor.getSnapshot().context;
  const entries = sorted.ordered.filter(({ page }) => page === layer.page).map((thread2) => [makePin(layer, thread2, sorted.label(thread2)), thread2]);
  const { ghost } = layer;
  return aim !== undefined && ghost !== undefined ? [...entries, [ghost, aim]] : entries;
};
var rehome = (layer) => {
  const lost = layer.threads.filter((thread2) => layer.ready && thread2.page === layer.page && !layer.homed.has(thread2.id) && !resolve(thread2.selector));
  for (const { context, height, id, width, x, y } of lost) {
    layer.homed.add(id);
    const target = context === undefined ? undefined : nearest(context);
    if (target) {
      emit2(layer, "anchor", {
        ...width !== undefined && { height, width },
        id,
        inspect: gather(target, pointAt(target, { x, y })),
        selector: selectorFor(target),
        x,
        y
      });
    }
  }
};
var settled = (layer) => {
  place(layer);
  readShown(layer);
};
var announce = (layer) => {
  if (layer.threads === layer.announced) {
    return;
  }
  layer.announced = layer.threads;
  emit2(layer, "threads", { threads: layer.threads });
};
var render = (layer) => {
  announce(layer);
  rehome(layer);
  const { activeElement } = layer.home;
  const sorted = order(layer);
  dropHidden(layer, sorted.ordered);
  layer.placed = new Map(pinsOf(layer, sorted));
  layer.pins.replaceChildren(...layer.placed.keys());
  renderPanel(layer, sorted);
  if (isHTML(activeElement)) {
    (layer.home.querySelector(`[data-focus="${CSS.escape(activeElement.dataset["focus"] ?? "")}"]`) ?? activeElement).focus();
  }
  settled(layer);
};
var select = (layer, id) => {
  layer.actor.send(id ? { id, type: "select" } : { type: "close" });
  render(layer);
  const target = layer.threads.find((thread2) => thread2.id === id);
  if (target && target.page !== layer.page) {
    location.assign(target.page);
    return;
  }
  resolve(target?.selector ?? "")?.scrollIntoView({ behavior: "smooth", block: "center" });
};
var show = (layer, id) => {
  select(layer, id);
  if (id) {
    emit2(layer, "select", { id });
  }
};
var advance = (found, { text = "", type }) => {
  const event = type === "status" ? { text, type: "agent.status" } : { type: type === "delete" ? "delete" : `agent.${type}` };
  const snapshot = thread.resolveState({
    context: { ...found },
    value: nest(found.state.split("."))
  });
  if (!snapshot.can(event)) {
    return;
  }
  const [{ context, value }] = transition(thread, snapshot, event);
  const state = dotted(value);
  const now = new Date;
  const said = { at: now.toISOString(), author: "agent", text };
  return {
    ...found,
    ...context,
    messages: type === "reply" ? [...found.messages, said] : found.messages,
    state,
    status: state === "resolved" ? "resolved" : "open"
  };
};
var act = (layer, detail) => {
  const found = layer.threads.find(({ id }) => id === detail.id);
  const next = found && advance(found, detail);
  if (!found || !next) {
    return false;
  }
  layer.threads = layer.threads.flatMap((candidate) => {
    if (candidate !== found) {
      return [candidate];
    }
    return next.state === "deleted" ? [] : [next];
  });
  render(layer);
  return true;
};
var onSelect = (layer, { target }) => {
  const id = isElement(target) ? target.closest("[data-id]")?.dataset["id"] : undefined;
  if (id === undefined) {
    return;
  }
  show(layer, id);
};
var pick = (layer) => {
  if (!inMode(layer, "picking")) {
    layer.actor.send({ type: "pick" });
  }
};
var composeAt = (layer, { target, x = whole / 2, y = whole / 2 }) => {
  if (!target.isConnected || layer.host.contains(target) || !inMode(layer, "idle", "picking")) {
    return;
  }
  const held = layer.threads.find((thread2) => thread2.status === "open" && thread2.page === layer.page && resolve(thread2.selector) === target);
  if (held) {
    show(layer, held.id);
    return;
  }
  pick(layer);
  layer.actor.send({ type: "press" });
  aimAt(layer, target, { point: pointAt(target, { x, y }) });
  layer.actor.send({ aim: { selector: selectorFor(target), x, y }, type: "release" });
};
var pickable = (layer, event) => {
  const { target } = event;
  const inside = event.composedPath().includes(layer.host);
  return !inside && target instanceof Element && inMode(layer, "picking", "marking") ? target : undefined;
};
var dismiss = (layer, target) => {
  const snapshot = layer.actor.getSnapshot();
  const focus = snapshot.matches({ menu: "open" }) ? "menu.toggle" : `actions.${snapshot.context.menuFor}`;
  if (inMode(layer, "picking")) {
    layer.actor.send({ type: "cancel" });
  } else if (snapshot.matches({ menu: "open" }) || snapshot.matches({ actions: "open" })) {
    touch(layer, { type: focus === "menu.toggle" ? "menu.close" : "actions.close" });
    layer.home.querySelector(`[data-focus="${CSS.escape(focus)}"]`)?.focus();
  } else if (inMode(layer, "idle") && !snapshot.matches({ panel: "closed" }) && !isEditable(target)) {
    select(layer, "");
  }
};
var onKey = (layer, event) => {
  const [target] = event.composedPath();
  if (event.key === "Escape") {
    dismiss(layer, target);
    return;
  }
  if (event.key !== "c" || event.repeat || event.altKey || event.ctrlKey || event.metaKey || isEditable(target)) {
    return;
  }
  layer.actor.send({ type: inMode(layer, "picking") ? "cancel" : "pick" });
};
var outline = (layer, { bottom, left, right, top }) => {
  moveTo(layer.box, left, top);
  Object.assign(layer.box.style, { height: `${bottom - top}px`, width: `${right - left}px` });
};
var spanOf = ({ left, top }, event) => ({
  bottom: Math.max(top, event.clientY),
  left: Math.min(left, event.clientX),
  right: Math.max(left, event.clientX),
  top: Math.min(top, event.clientY)
});
var claim = (layer, event) => {
  if (!inMode(layer, "boxing", "marking")) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
};
var onHover = (layer, event) => {
  claim(layer, event);
  const { down } = layer;
  if (down && inMode(layer, "marking") && Math.hypot(event.clientX - down.left, event.clientY - down.top) > dragSlop) {
    layer.actor.send({ type: "move" });
  }
  const target = pickable(layer, event);
  const span = down && inMode(layer, "boxing") ? spanOf(down, event) : target?.getBoundingClientRect();
  layer.box.hidden = span === undefined;
  if (span !== undefined) {
    outline(layer, span);
  }
};
var leave = (layer, event) => {
  const { compose } = layer;
  if (compose && !event.composedPath().includes(compose) && (compose.querySelector("textarea")?.value.trim() ?? "") === "") {
    layer.actor.send({ type: "cancel" });
  }
};
var onPress = (layer, event) => {
  leave(layer, event);
  const target = inMode(layer, "picking") ? pickable(layer, event) : undefined;
  if (!target) {
    return;
  }
  layer.down = { left: event.clientX, target, top: event.clientY };
  layer.actor.send({ type: "press" });
  claim(layer, event);
};
var display = (layer, url) => {
  layer.shot = url;
  if (layer.picture) {
    layer.picture.hidden = url === undefined;
    layer.picture.src = url ?? "";
  }
  place(layer);
};
var keep = (layer, url) => {
  display(layer, url);
  try {
    sessionStorage.setItem(shotKey, url);
  } catch {}
};
var landed = async (pending) => {
  try {
    return await pending;
  } catch {
    return;
  }
};
var capture = async (layer, rect) => {
  const pending = layer.shoot(rect);
  layer.pending = pending;
  const url = await landed(pending);
  if (url !== undefined && layer.pending === pending) {
    keep(layer, url);
  }
};
var swallowClick = () => {
  const swallow = new AbortController;
  document.addEventListener("click", (click) => {
    click.preventDefault();
    click.stopPropagation();
  }, { capture: true, once: true, signal: swallow.signal });
  setTimeout(() => {
    swallow.abort();
  }, 0);
};
var onRelease = (layer, event) => {
  claim(layer, event);
  if (!layer.down || !inMode(layer, "boxing")) {
    return;
  }
  const span = spanOf(layer.down, event);
  const holder = holding(layer.down.target, span);
  swallowClick();
  const rect = {
    height: span.bottom - span.top,
    left: span.left,
    top: span.top,
    width: span.right - span.left
  };
  capture(layer, rect);
  aimAt(layer, holder, { point: { x: event.clientX, y: event.clientY }, rect });
  layer.actor.send({
    aim: { selector: selectorFor(holder), ...boxOf(holder, span) },
    type: "release"
  });
};
var onPick = (layer, event) => {
  const target = pickable(layer, event);
  if (!target) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (inMode(layer, "picking")) {
    layer.actor.send({ type: "press" });
  }
  aimAt(layer, target, { point: { x: event.clientX, y: event.clientY } });
  layer.actor.send({
    aim: { selector: selectorFor(target), ...pinOf(target, event.clientX, event.clientY) },
    type: "release"
  });
};
var drafted = (layer, aim) => {
  const hollow = pinButton(String(layer.pins.querySelectorAll('[data-status="open"]').length + 1));
  hollow.dataset["draft"] = "true";
  if (aim.width !== undefined) {
    hollow.append(boxFrame());
  }
  layer.placed.set(hollow, aim);
  layer.pins.append(hollow);
  place(layer);
  return hollow;
};
var pictureOf = (layer) => {
  const picture = create("img", { alt: "screenshot of the box" });
  layer.picture = picture;
  display(layer, sessionStorage.getItem(shotKey) ?? undefined);
  return picture;
};
var openCompose = (layer, aim) => {
  layer.ghost = drafted(layer, aim);
  const compose = create("div", { id: "compose" });
  layer.compose = compose;
  const area = field("compose", "comment", {
    cancel: () => {
      layer.actor.send({ type: "cancel" });
    },
    submit: (text) => {
      const sent = emit2(layer, "open", { ...aim, inspect: kept(layer), shot: layer.shot, text });
      if (sent) {
        layer.ghost = undefined;
        layer.actor.send({ type: "send" });
      }
      return sent;
    }
  });
  compose.append(pictureOf(layer), area, create("small", { textContent: "enter to send · esc to cancel" }));
  moveTo(compose, 0, 0);
  layer.shadow.append(compose);
  place(layer);
  area.focus();
};
var cross = (layer) => {
  const { style } = document.documentElement;
  layer.cursor ??= style.cursor;
  Object.assign(style, { cursor: "crosshair", userSelect: "none" });
};
var uncross = (layer) => {
  if (layer.cursor === undefined) {
    return;
  }
  Object.assign(document.documentElement.style, { cursor: layer.cursor, userSelect: "" });
  layer.cursor = undefined;
  layer.box.hidden = true;
};
var closeCompose = (layer) => {
  layer.compose?.remove();
  layer.ghost?.remove();
  Object.assign(layer, {
    compose: undefined,
    ghost: undefined,
    inspect: undefined,
    pending: undefined,
    picture: undefined,
    shot: undefined
  });
  wipe("compose");
};
var sync = (layer) => {
  const { aim } = layer.actor.getSnapshot().context;
  (inMode(layer, "boxing", "marking", "picking") ? cross : uncross)(layer);
  if (!inMode(layer, "composing")) {
    if (layer.compose) {
      closeCompose(layer);
    }
  } else if (aim && !layer.compose) {
    openCompose(layer, aim);
  }
};
var onOutside = (layer, event) => {
  const inside = event.composedPath().some((node) => isElement(node) && (node.id === "filter" || isHTML(node) && node.dataset["menu"] === "actions"));
  const snapshot = layer.actor.getSnapshot();
  if (!inside && snapshot.matches({ menu: "open" })) {
    touch(layer, { type: "menu.close" });
  }
  if (!inside && snapshot.matches({ actions: "open" })) {
    touch(layer, { type: "actions.close" });
  }
};
var rules = (win) => {
  const sheet = new win.CSSStyleSheet;
  sheet.replaceSync(`${css} aside { left: 0; width: auto; }`);
  return sheet;
};
var dress = (layer, win) => {
  const { body } = win.document;
  const style = getComputedStyle(layer.host);
  for (const name of hudVariables) {
    body.style.setProperty(name, style.getPropertyValue(name));
  }
  body.style.cssText += "background: var(--hud-bg, #07080a); margin: 0;";
  const host = win.document.createElement("div");
  body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  shadow.adoptedStyleSheets = [rules(win)];
  return shadow;
};
var hear = (layer, { stop, win }, shadow) => {
  const { signal } = stop;
  const early = { capture: true, signal };
  shadow.addEventListener("click", (event) => {
    onSelect(layer, event);
  }, { signal });
  win.document.addEventListener("click", (event) => {
    onOutside(layer, event);
  }, early);
  win.document.addEventListener("keydown", (event) => {
    onKey(layer, event);
  }, early);
  win.addEventListener("pagehide", () => {
    touch(layer, { type: "dock" });
  }, { signal });
};
var enter = (layer, pip) => {
  const shadow = dress(layer, pip.win);
  shadow.append(layer.panel);
  layer.home = shadow;
  hear(layer, pip, shadow);
};
var float = (layer) => {
  const { pip } = layer;
  if (!pip) {
    return;
  }
  if (!layer.actor.getSnapshot().matches({ panel: "pip" })) {
    pip.stop.abort();
    layer.pip = undefined;
    layer.home = layer.shadow;
    layer.box.after(layer.panel);
    pip.win.close();
  } else if (layer.home === layer.shadow) {
    enter(layer, pip);
  }
};
var request = async (layer) => {
  const { height, width } = layer.panel.getBoundingClientRect();
  try {
    const win = await documentPictureInPicture.requestWindow({
      height: Math.round(height),
      width: Math.round(width)
    });
    return [{ stop: new AbortController, win }];
  } catch {
    return [];
  }
};
var popOut = async (layer) => {
  const [pip] = await request(layer);
  if (!pip) {
    return false;
  }
  Object.assign(layer, { pip });
  touch(layer, { type: "pop" });
  float(layer);
  return true;
};
var toggleFloat = async (layer) => {
  const snapshot = layer.actor.getSnapshot();
  if (snapshot.matches({ panel: "pip" })) {
    touch(layer, { type: "dock" });
  } else if (!snapshot.matches({ panel: "parked" })) {
    await popOut(layer);
  }
};
var repop = (layer, signal) => {
  const once = new AbortController;
  signal.addEventListener("abort", () => {
    once.abort();
  });
  const gesture = async () => {
    once.abort();
    if (layer.actor.getSnapshot().matches({ panel: "parked" }) && !await popOut(layer)) {
      touch(layer, { type: "dock" });
    }
  };
  for (const type of ["keydown", "pointerdown"]) {
    document.addEventListener(type, () => {
      gesture();
    }, { capture: true, signal: once.signal });
  }
};
var remember = (layer) => {
  sessionStorage.setItem("hud:layer", JSON.stringify(layer.actor.getPersistedSnapshot()));
  sync(layer);
  const snapshot = layer.actor.getSnapshot();
  emit2(layer, "state", {
    draft: snapshot.matches({ pointer: "composing" }) ? snapshot.context.aim : undefined,
    value: snapshot.value
  });
  const view = viewOf(layer);
  const key = `${view.resolved}/${view.scope}`;
  if (key === layer.view) {
    return;
  }
  layer.view = key;
  emit2(layer, "view", view);
};
var answer = async (layer, { done, rect, scale }) => {
  done(await landed(layer.shoot(rect, scale)) ?? "");
};
var requests = (layer, signal) => {
  layer.host.addEventListener("hud:paint", (event) => {
    answer(layer, event.detail);
  }, { signal });
  layer.host.addEventListener("hud:compose", (event) => {
    composeAt(layer, event.detail);
  }, { signal });
  layer.host.addEventListener("hud:agent", (event) => {
    if (!act(layer, event.detail)) {
      event.preventDefault();
    }
  }, { signal });
  layer.host.addEventListener("hud:show", (event) => {
    show(layer, event.detail.id);
  }, { signal });
};
var listen = (layer, signal) => {
  const options = { capture: true, signal };
  document.addEventListener("keydown", (event) => {
    onKey(layer, event);
  }, options);
  document.addEventListener("pointermove", (event) => {
    onHover(layer, event);
  }, options);
  document.addEventListener("pointerdown", (event) => {
    onPress(layer, event);
  }, options);
  document.addEventListener("pointerup", (event) => {
    onRelease(layer, event);
  }, options);
  document.addEventListener("click", (event) => {
    onPick(layer, event);
    onOutside(layer, event);
  }, options);
  layer.shadow.addEventListener("click", (event) => {
    onSelect(layer, event);
  });
  requests(layer, signal);
};
var observe = (layer, signal) => {
  const schedule = () => {
    layer.frame ||= requestAnimationFrame(() => {
      layer.frame = 0;
      place(layer);
    });
  };
  const resize = new ResizeObserver(schedule);
  const mutation = new MutationObserver(schedule);
  resize.observe(document.documentElement);
  mutation.observe(document.body, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true
  });
  addEventListener("scroll", schedule, { capture: true, signal });
  addEventListener("resize", schedule, { signal });
  signal.addEventListener("abort", () => {
    resize.disconnect();
    mutation.disconnect();
    cancelAnimationFrame(layer.frame);
  });
};
var createLayer = (host, shadow, { page, shoot, threads }) => {
  const sheet = new CSSStyleSheet;
  sheet.replaceSync(css);
  shadow.adoptedStyleSheets = [sheet];
  const layer2 = {
    actor: revive((snapshot) => createActor(layer, { snapshot }), "hud:layer"),
    box: create("div", { hidden: true, id: "box" }),
    fields: new Map,
    frame: 0,
    home: shadow,
    homed: new Set,
    host,
    page,
    panel: create("aside", { hidden: true }),
    pins: create("div", { id: "pins" }),
    placed: new Map,
    pop: () => {
      toggleFloat(layer2);
    },
    ready: false,
    refresh: () => {
      render(layer2);
    },
    shadow,
    shoot,
    threads
  };
  shadow.append(layer2.pins, layer2.box, layer2.panel);
  return layer2;
};
var settleAfter = (layer, signal, settle) => {
  const timer = setTimeout(() => {
    layer.ready = true;
    render(layer);
  }, settle);
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
  });
};
var start = (layer, signal, served) => {
  layer.actor.start();
  layer.actor.send({ type: "restore" });
  layer.actor.send({ type: served ? "link.server" : "link.static" });
  repop(layer, signal);
  layer.actor.subscribe(() => {
    remember(layer);
    float(layer);
  });
  render(layer);
  remember(layer);
  listen(layer, signal);
  observe(layer, signal);
};
var mount = ({
  host = document.querySelector("hud-link"),
  page = location.pathname,
  served = false,
  settle = settleTime,
  shoot = paint,
  threads = []
} = {}) => {
  if (!host) {
    throw new Error("@jlg/hud: no <hud-link> element to mount into");
  }
  const root = create("div");
  host.append(root);
  const layer = createLayer(host, root.attachShadow({ mode: "open" }), { page, shoot, threads });
  const controller = new AbortController;
  settleAfter(layer, controller.signal, settle);
  start(layer, controller.signal, served);
  return {
    destroy: () => {
      controller.abort();
      layer.pip?.stop.abort();
      layer.pip?.win.close();
      layer.actor.stop();
      uncross(layer);
      root.remove();
    },
    get link() {
      return linkOf(layer);
    },
    get page() {
      return layer.page;
    },
    set page(value) {
      layer.page = value;
      render(layer);
    },
    pick: () => {
      pick(layer);
    },
    select: (id) => {
      select(layer, id);
    },
    get threads() {
      return layer.threads;
    },
    set threads(value) {
      layer.threads = value;
      render(layer);
    }
  };
};
// src/moves.ts
var kinds = {
  delete: "delete",
  edit: "user.edit",
  open: "user.reply",
  read: "user.read",
  reopen: "reopen",
  reply: "user.reply",
  resolve: "user.resolve"
};
var flat2 = (text = "") => text.replaceAll(/[\n\r]+/gu, " ");
var shortId = 8;
var short = ({ id }) => id.slice(0, shortId);
var said = (thread2, message) => `${message === thread2.messages[0] ? `comment ${short(thread2)} ${thread2.page} ${flat2(thread2.context)}` : `reply ${short(thread2)} ${thread2.page}`} | ${flat2(message.text)}`;
var now = () => {
  const date = new Date;
  return date.toISOString();
};
var quiet = () => "";
var reply = (thread2, { text = "" }, author) => {
  const message = { at: now(), author, text };
  thread2.messages.push(message);
  return author === "user" ? said(thread2, message) : "";
};
var effects = {
  anchor: (thread2, { context, inspect }) => {
    Object.assign(thread2, { context, inspect });
    return "";
  },
  edit: (thread2, { index = -1, text = "" }) => {
    const message = thread2.messages[index];
    if (message?.author !== "user") {
      return false;
    }
    Object.assign(message, { edited: now(), text });
    return said(thread2, message);
  },
  open: reply,
  reply
};
var refused = (error) => ({ error, lines: [], receipts: [] });
var aimOf = ({
  height,
  page,
  selector,
  width,
  x,
  y
}) => ({
  height,
  page,
  selector,
  width,
  x,
  y
});
var run = (snapshot, [event, ...rest]) => {
  if (!event) {
    return snapshot;
  }
  return snapshot.can(event) ? run(transition(thread, snapshot, event)[0], rest) : `${event.type} not taken in ${dotted(snapshot.value)}`;
};
var settle = (thread2, next, words) => {
  const state = dotted(next.value);
  const status = state === "resolved" ? "resolved" : "open";
  const flipped = status !== thread2.status;
  Object.assign(thread2, next.context, { state, status });
  if (state === "deleted") {
    return { gone: true, lines: [`deleted ${short(thread2)}`], receipts: [] };
  }
  return {
    lines: [words, ...flipped ? [`status ${short(thread2)} ${status}`] : []].filter(Boolean),
    receipts: words ? [thread2] : []
  };
};
var apply = (thread2, { author, detail = {}, events, name }) => {
  const context = aimOf(thread2);
  const value = nest(thread2.state.split("."));
  const next = run(thread.resolveState({ context, value }), events);
  if (typeof next === "string") {
    return refused(next);
  }
  const effect = effects[name] ?? quiet;
  const words = effect(thread2, detail, author);
  return words === false ? refused(`${name} refused`) : settle(thread2, next, words);
};
var eventOf = ({ height, name, selector, width, x, y }) => name === "anchor" ? { height, selector, type: "user.anchor", width, x, y } : { type: kinds[name] };
var birth = ({ context, height, inspect, page, selector, width, x, y }, id, more = {}) => {
  const [{ value }] = initialTransition(thread, { page, selector, x, y });
  return {
    context,
    height,
    id,
    inspect,
    messages: [],
    page,
    selector,
    ...more,
    state: dotted(value),
    status: "open",
    width,
    x,
    y
  };
};

// src/link.ts
var retry = 1000;
var labelLength = 120;
var middle = 50;
var scroll = "hud:scroll";
var kept2 = "hud:local";
var names = ["anchor", "delete", "edit", "open", "read", "reopen", "reply", "resolve"];
var blank = { id: "", page: "", selector: "", text: "", x: 0, y: 0 };
var parse2 = JSON.parse;
var parseKept = JSON.parse;
var loadKept = (text) => parseKept(text ?? "null") ?? [];
var textOf = (node) => (node.textContent ?? "").trim().replaceAll(/\s+/gu, " ");
var contextOf = (element) => {
  const label = element.getAttribute("alt") ?? element.getAttribute("aria-label") ?? textOf(element).slice(0, labelLength);
  const heading = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].findLast((candidate) => candidate.compareDocumentPosition(element) === Node.DOCUMENT_POSITION_FOLLOWING);
  return `${element.localName} "${label}"${heading ? ` · under "${textOf(heading)}"` : ""}`;
};
var shotOf2 = ({ shot }) => shot === undefined ? {} : { shot };
var urlOf = ({ href }) => new URL(href);
var swap = (path) => {
  const links = [...document.querySelectorAll("link[rel=stylesheet]")];
  const hits = links.filter((link) => urlOf(link).pathname.endsWith(`/${path}`));
  const swapped = hits.length > 0 ? hits : links;
  for (const link of swapped) {
    const url = urlOf(link);
    url.searchParams.set("hud", String(Date.now()));
    link.href = url.href;
  }
};
var reload = (path) => {
  if (path.endsWith(".css")) {
    swap(path);
    return;
  }
  sessionStorage.setItem(scroll, String(scrollY));
  location.reload();
};
var inspect = ({ request, selector, x = middle, y = middle }, socket) => {
  const element = resolve(selector);
  const state = element ? JSON.stringify(gather(element, pointAt(element, { x, y })) ?? {}) : "null";
  socket.send(`{"name":"inspect","request":${JSON.stringify(request)},"state":${state}}`);
};
var recall2 = () => {
  try {
    return loadKept(localStorage.getItem(kept2));
  } catch {
    return [];
  }
};
var store = (threads) => {
  try {
    localStorage.setItem(kept2, JSON.stringify(threads));
  } catch {}
};
var heard = (live, socket, data) => {
  if (live.socket !== socket) {
    return;
  }
  const frame = parse2(String(data));
  if ("reload" in frame) {
    reload(frame.reload);
  } else if ("inspect" in frame) {
    inspect(frame.inspect, socket);
  } else {
    live.frame = frame;
    live.hud.threads = frame;
  }
};
var connect = (live) => {
  const socket = new WebSocket(`ws://${location.host}/__hud/ws`);
  live.socket = socket;
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({ name: "hello", page: live.hud.page }));
  });
  socket.addEventListener("message", ({ data }) => {
    heard(live, socket, data);
  });
  socket.addEventListener("close", () => {
    if (live.socket === socket) {
      live.timer = setTimeout(() => {
        connect(live);
      }, retry);
    }
  });
};
var follow2 = (live) => {
  const server = live.hud.link === "server";
  if (server === live.on) {
    return;
  }
  live.on = server;
  if (server) {
    live.hud.threads = live.frame;
    connect(live);
    return;
  }
  clearTimeout(live.timer);
  const { socket } = live;
  live.socket = undefined;
  socket?.close();
  live.hud.threads = live.held;
};
var move = (live, detail) => {
  const born = detail.name === "open" ? birth(detail, crypto.randomUUID(), shotOf2(detail)) : undefined;
  const thread = born ?? live.held.find(({ id }) => id === detail.id);
  const { gone = false } = thread ? apply(thread, { author: "user", detail, events: [eventOf(detail)], name: detail.name }) : {};
  live.held = [...live.held, ...born ? [born] : []].filter((other) => !(gone && other === thread));
  store(live.held);
  live.hud.threads = live.held;
};
var send = (live, name, event) => {
  const { detail } = event;
  const element = "selector" in detail ? resolve(detail.selector) : undefined;
  const { hud } = live;
  const frame = { ...detail, context: element && contextOf(element), name, page: hud.page };
  if (hud.link !== "server") {
    move(live, { ...blank, ...frame });
  } else if (live.socket?.readyState === WebSocket.OPEN) {
    live.socket.send(JSON.stringify(frame));
  } else {
    event.preventDefault();
  }
};
var link = (hud, host) => {
  addEventListener("load", () => {
    scrollTo(0, Number(sessionStorage.getItem(scroll)));
    sessionStorage.removeItem(scroll);
  });
  const live = { frame: [], held: recall2(), hud };
  host?.addEventListener("hud:state", () => {
    follow2(live);
  });
  host?.addEventListener("hud:threads", ({ detail }) => {
    if (hud.link === "server") {
      return;
    }
    live.held = detail.threads;
    store(live.held);
  });
  for (const name of names) {
    host?.addEventListener(`hud:${name}`, (event) => {
      send(live, name, event);
    });
  }
  follow2(live);
};

// src/client.ts
var host = document.querySelector("hud-link");
link(mount({ host, served: host?.hasAttribute("server") === true }), host);
