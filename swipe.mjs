const INTERACTIVE = [
  "a", "button", "input", "textarea", "select", "label", "summary", "audio[controls]", "video[controls]",
  "[role='button']", "[role='link']", "[role='switch']", "[contenteditable]:not([contenteditable='false'])", "[data-no-swipe]"
].join(",");

const AXIS_SLOP = 9;
const AXIS_RATIO = 1.2;
const VELOCITY_WINDOW = 90;
const FLICK_DISTANCE = 22;
const FLICK_SPEED = .48;
const EDGE_SCALE = .48;
const EDGE_LENGTH = 128;
const GLIDE_TIME = 120;

export function bindCardSwipe(root, onMove, canMove) {
  const document = root.ownerDocument;
  const view = document.defaultView;
  const listeners = new view.AbortController();
  const { signal } = listeners;
  const reducedMotion = view.matchMedia("(prefers-reduced-motion: reduce)");
  const baseTranslation = root.style.translate;
  let gesture = null;
  let frame = 0;
  let offset = 0;
  let desiredOffset = 0;
  let gliding = false;
  let suppressClickUntil = 0;

  function draw(distance) {
    offset = distance;
    root.style.translate = distance ? `${distance}px` : baseTranslation;
  }

  function cancelFrame() {
    view.cancelAnimationFrame(frame);
    frame = 0;
    gliding = false;
  }

  function settle(releaseVelocity = 0) {
    cancelFrame();
    if (reducedMotion.matches || Math.abs(offset) < .25) {
      draw(0);
      return;
    }

    // Critically damped spring, starting from the last rendered position.
    const start = view.performance.now();
    const initial = offset;
    const velocity = Math.max(-.8, Math.min(.8, releaseVelocity));
    const frequency = .022;
    function tick(now) {
      const elapsed = Math.max(0, now - start);
      const position = (initial + (velocity + frequency * initial) * elapsed) * Math.exp(-frequency * elapsed);
      if (reducedMotion.matches || elapsed >= 420 || (elapsed > 75 && Math.abs(position) < .25)) {
        frame = 0;
        draw(0);
        return;
      }
      draw(position);
      frame = view.requestAnimationFrame(tick);
    }
    frame = view.requestAnimationFrame(tick);
  }

  function glide(direction, releaseVelocity) {
    cancelFrame();
    if (reducedMotion.matches) {
      draw(0);
      onMove(direction);
      return;
    }

    const start = view.performance.now();
    const initial = offset;
    const speed = Math.max(0, Math.min(1.2, -direction * releaseVelocity));
    const travel = Math.max(26, speed * GLIDE_TIME * .52);
    gliding = true;

    function tick(now) {
      const progress = Math.max(0, (now - start) / GLIDE_TIME);
      if (progress >= 1 || reducedMotion.matches) {
        frame = 0;
        gliding = false;
        if (root.isConnected && canMove(direction)) onMove(direction);
        draw(0);
        return;
      }

      // Start at the rendered position and release speed, then decelerate into the swap.
      const eased = progress ** 2 * (3 - 2 * progress);
      const momentum = progress * (1 - progress) ** 2 * speed * GLIDE_TIME;
      draw(initial - direction * (travel * eased + momentum));
      frame = view.requestAnimationFrame(tick);
    }

    frame = view.requestAnimationFrame(tick);
  }

  function start(event) {
    if (gesture || !event.isPrimary || event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target instanceof view.Element ? event.target : root;
    const interactive = target.closest(INTERACTIVE);
    const control = interactive && interactive !== root && root.contains(interactive);
    if (control && !gliding) return;

    cancelFrame();
    gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: offset,
      width: root.clientWidth,
      axis: control ? "control" : null,
      samples: [{ x: event.clientX, time: event.timeStamp }]
    };
  }

  function record(event) {
    const samples = gesture.samples;
    samples.push({ x: event.clientX, time: event.timeStamp });
    while (samples.length > 1 && event.timeStamp - samples[0].time > VELOCITY_WINDOW) samples.shift();
  }

  function clearMouseSelection(event) {
    if (event.pointerType !== "mouse") return;
    const selection = view.getSelection();
    if (selection && !selection.isCollapsed && root.contains(selection.anchorNode) && root.contains(selection.focusNode)) {
      selection.removeAllRanges();
    }
  }

  function move(event) {
    if (gesture?.id !== event.pointerId || gesture.axis === "control") return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    const horizontal = Math.abs(dx);
    const vertical = Math.abs(dy);

    if (!gesture.axis) {
      if (vertical > AXIS_SLOP && vertical > horizontal * AXIS_RATIO) {
        gesture.axis = "y";
        settle();
      } else if (horizontal > AXIS_SLOP && horizontal > vertical * AXIS_RATIO) {
        gesture.axis = "x";
        root.setPointerCapture(event.pointerId);
        clearMouseSelection(event);
      }
    }
    if (gesture.axis !== "x") return;

    if (event.pointerType === "mouse") event.preventDefault();
    record(event);
    const direction = dx < 0 ? 1 : -1;
    const resisted = dx * EDGE_SCALE / (1 + horizontal / EDGE_LENGTH);
    desiredOffset = gesture.from + (canMove(direction) ? dx : resisted);
    if (!frame) {
      frame = view.requestAnimationFrame(() => {
        frame = 0;
        draw(desiredOffset);
      });
    }
  }

  function finish(event, cancelled = false) {
    if (!gesture || (event && gesture.id !== event.pointerId)) return;
    let direction = 0;
    let velocity = 0;

    if (!cancelled && gesture.axis === "x") {
      record(event);
      const dx = event.clientX - gesture.x;
      const first = gesture.samples[0];
      velocity = (event.clientX - first.x) / Math.max(12, event.timeStamp - first.time);
      const cutoff = Math.max(52, Math.min(96, gesture.width * .23));
      const flick = Math.abs(dx) >= FLICK_DISTANCE && Math.sign(dx) * velocity >= FLICK_SPEED;
      const requestedDirection = dx < 0 ? 1 : -1;
      if (canMove(requestedDirection)) {
        if (Math.abs(dx) >= cutoff || flick) direction = requestedDirection;
      } else {
        velocity *= EDGE_SCALE / (1 + Math.abs(dx) / EDGE_LENGTH) ** 2;
      }
      suppressClickUntil = view.performance.now() + 400;
    }

    const id = gesture.id;
    gesture = null;
    if (root.hasPointerCapture(id)) root.releasePointerCapture(id);
    if (direction) glide(direction, velocity);
    else settle(velocity);
  }

  root.addEventListener("pointerdown", start, { signal });
  root.addEventListener("lostpointercapture", (event) => {
    if (event.target === root) finish(event, true);
  }, { signal });
  root.addEventListener("click", (event) => {
    if (!event.detail || view.performance.now() > suppressClickUntil) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClickUntil = 0;
  }, { signal, capture: true });

  document.addEventListener("pointerdown", (event) => {
    suppressClickUntil = 0;
    if (gesture && gesture.id !== event.pointerId && event.pointerType === "touch") finish(null, true);
  }, { signal, capture: true });
  document.addEventListener("pointermove", move, { signal });
  document.addEventListener("pointerup", finish, { signal });
  document.addEventListener("pointercancel", (event) => finish(event, true), { signal });
  view.addEventListener("blur", () => {
    if (gliding) settle();
    else finish(null, true);
  }, { signal });

  return () => {
    listeners.abort();
    finish(null, true);
    cancelFrame();
    draw(0);
  };
}
