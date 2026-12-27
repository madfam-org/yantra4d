import { useRef, useState, type PointerEvent, type WheelEvent } from 'react';

/** The controls and the ring share one position, in project-sized steps. */
export function useCarouselNavigation(count: number) {
  const [steps, setSteps] = useState(0);
  const offset = useRef(0);
  const drag = useRef<{ id: number; x: number; y: number; width: number } | null>(null);
  const wheel = useRef({ at: 0, distance: 0, moved: false });

  function step(by: number) {
    if (count > 1) setSteps((current) => current + by);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (count < 2 || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      width: Math.min(280, Math.max(120, event.currentTarget.clientWidth / 2)),
    };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current;
    if (!from || from.id !== event.pointerId) return;
    const dx = from.x - event.clientX;
    // Leave vertical gestures to the document, including diagonal page scrolls.
    const horizontal = Math.abs(dx) > Math.abs(from.y - event.clientY);
    // A single drag should never travel a full circle back to the same project.
    const travel = Math.min(count - 1, Math.abs(dx) / from.width);
    offset.current = horizontal ? Math.sign(dx) * travel : 0;
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    offset.current = 0;
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    move(event);
    const distance = Math.abs(offset.current);
    if (distance >= 0.25) step(Math.sign(offset.current) * Math.max(1, Math.round(distance)));
    cancel(event);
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
