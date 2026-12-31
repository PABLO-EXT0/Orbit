// Orbit fills the window. Below 700 px it uses the phone layout, and it follows the window when that changes.
const desktop = matchMedia('(min-width: 700px)');
const query = new URLSearchParams(location.search);
const layout = () => desktop.matches ? 'pc' : 'phone';
const fixed = query.get('device');
const demo = Api ? null : demoBackend(query.get('demo') ?? 'updates', fixed === 'pc' || fixed === 'phone' ? fixed : layout());
// The world is loaded on its own: where 3D cannot run, everything else still does.
const hub = new Screen(document.getElementById('app'), Api ?? demo, () => import('./scene/world.js'));
hub.setLayout(layout());
desktop.addEventListener('change', () => { hub.setLayout(layout()); if (!fixed) demo?.setDevice(layout()); });
hub.start();
