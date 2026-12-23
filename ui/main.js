// Orbit fills the window. Below 700 px it is the phone version.
const hub = new Screen(document.getElementById('app'), innerWidth < 700 ? 'phone' : 'pc', 'orbit');
hub.el.classList.add('fill');
