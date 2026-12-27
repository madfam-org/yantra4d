import { useRef, useState, type PointerEvent, type WheelEvent } from 'react';

const MAX_TILT = Math.PI / 3;
type Drag = {
  id: number;
  x: number;
  y: number;
  width: number;
  tilt: number;
  mouse: boolean;
  axis?: 'browse' | 'tilt';
};

/** The controls and the ring share one position, in project-sized steps. */
export function useCarouselNavigation(count: number) {
  const [steps, setSteps] = useState(0);
  const offset = useRef(0);
  const tilt = useRef(0);
  const drag = useRef<Drag | null>(null);
  const wheel = useRef({ at: 0, distance: 0, moved: false });

  function step(by: number) {
    if (count < 2) return;
    drag.current = null;
    offset.current = 0;
    tilt.current = 0;
    setSteps((current) => current + by);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    const mouse = event.pointerType === 'mouse';
    if (!count || (!mouse && count < 2) || drag.current || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      width: Math.min(280, Math.max(120, event.currentTarget.clientWidth / 2)),
      mouse,
      tilt: tilt.current,
    };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current;
    if (!from || from.id !== event.pointerId) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    const horizontal = Math.abs(dx) > Math.abs(dy);
    if (from.mouse) {
      // Lock only mouse drags. A sideways drift while inspecting a face
      // must never commit a different selection on release.
      if (!from.axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
        from.axis = horizontal ? 'browse' : 'tilt';
      }
      if (from.axis === 'tilt') {
        // Screen Y grows downwards. A negative X rotation lifts the front.
        tilt.current = Math.max(-MAX_TILT, Math.min(MAX_TILT, from.tilt - dy * Math.PI / 360));
        return;
      }
    } else if (!horizontal) {
      // Touch and pen keep their original swipe and native page scrolling.
      offset.current = 0;
      return;
    }
    // A single drag should never travel a full circle back to the same project.
    const travel = Math.min(count - 1, Math.abs(dx) / from.width);
    offset.current = Math.sign(from.mouse ? dx : -dx) * travel;
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    tilt.current = drag.current.tilt;
    drag.current = null;
    offset.current = 0;
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    move(event);
    const travel = offset.current;
    drag.current = null;
    offset.current = 0;
    if (Math.abs(travel) >= 0.25) step(Math.sign(travel) * Math.max(1, Math.round(Math.abs(travel))));
  }

  function scroll(event: WheelEvent<HTMLDivElement>) {
    if (count < 2 || event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    const gesture = wheel.current;
    if (event.timeStamp - gesture.at > 180) {
      gesture.distance = 0;
      gesture.moved = false;
    }
    gesture.at = event.timeStamp;
    gesture.distance += event.deltaX * (event.deltaMode === 0 ? 1 : 16);
    if (!gesture.moved && Math.abs(gesture.distance) >= 36) {
      step(Math.sign(gesture.distance));
      gesture.moved = true;
    }
  }

  return {
    steps,
    offset,
    tilt,
    step,
    index: count ? ((steps % count) + count) % count : 0,
    handlers: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onWheel: scroll,
    },
  };
}
