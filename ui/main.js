// Orbit fills the window. Below 700 px it uses the phone layout, and it follows the window when that changes.
const narrow = matchMedia('(max-width: 699.98px)');
const query = new URLSearchParams(location.search);
const layout = () => narrow.matches ? 'phone' : 'pc';
const fixed = query.get('device');
const demo = Api ? null : demoBackend(query.get('demo') ?? 'updates', fixed === 'pc' || fixed === 'phone' ? fixed : layout());
const hub = new Screen(document.getElementById('app'), Api ?? demo);
hub.setLayout(layout());
narrow.addEventListener('change', () => { hub.setLayout(layout()); if (!fixed) demo?.setDevice(layout()); });
hub.start();
