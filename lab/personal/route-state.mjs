export function createRouteState() {
  return Object.freeze({ current_route: null, current_step: 0, region: null, pending_questions: Object.freeze([]) });
}

export function startRoute(topic) {
  return updateRoute(createRouteState(), { current_route: topic, current_step: 1 });
}

export function updateRoute(prev, {
  current_route = prev.current_route,
  current_step = prev.current_step,
  region = prev.region,
  pending_questions,
}) {
  return Object.freeze({
    current_route, current_step, region,
    pending_questions: pending_questions === undefined ? prev.pending_questions : Object.freeze([...pending_questions]),
  });
}

export function completeStep(route) {
  return updateRoute(route, { current_step: route.current_step + 1 });
}
