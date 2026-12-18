// Opt in for this document only. Hash-router chapter changes preserve the query;
// ordinary visits, unknown values and non-touch desktops keep the normal gutter.
const requested = new URLSearchParams(window.location.search).get('navigatorGesture');
const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const mode = touch ? requested : null;
const selective = mode === 'selective' || mode === 'combined';
const overscroll = mode === 'overscroll' || mode === 'combined';

export const navigatorExperiment = {
  edge: mode === 'control' || selective || overscroll,
  selective,
  overscroll,
};
