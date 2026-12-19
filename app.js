const SUPABASE_URL = 'https://dthbtvdnzaphyfkeqxfv.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR0aGJ0dmRuemFwaHlma2VxeGZ2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyOTE1ODcsImV4cCI6MjExMTg2NzU4N30.SNUEr6g_tVNXfIiVkWtHnQgk7GxyqEeC25Is_SuDDCY';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
let chartInstance = null;

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function showError(message) {
  const banner = document.getElementById('error-banner');
  if (!banner) return;
  if (!message) {
    banner.hidden = true;
    banner.textContent = '';
    return;
  }
  banner.hidden = false;
  banner.textContent = message;
}

function renderChart(labels, values) {
  const ctx = document.getElementById('evacueesChart').getContext('2d');

  if (chartInstance) {
    chartInstance.data.labels = labels;
    chartInstance.data.datasets[0].data = values;
    chartInstance.update();
    return;
  }

  chartInstance = new window.Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Evacuees',
          data: values,
          backgroundColor: '#7c3aed',
          borderRadius: 8,
          maxBarThickness: 56,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => ` ${context.parsed.y.toLocaleString()} evacuees`,
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
          grid: { color: '#ede9fe' },
        },
        x: {
          grid: { display: false },
        },
      },
    },
  });
}

async function fetchActiveEvent() {
  const { data: active } = await db
    .from('evacuation_events')
    .select('id, event_name, status')
    .eq('status', 'Active')
    .order('declared_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (active) return active;

  const { data: recent } = await db
    .from('evacuation_events')
    .select('id, event_name, status')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return recent || null;
}

async function loadMonitorData() {
  showError('');

  try {
    const [activeEvent, centersRes, householdsRes] = await Promise.all([
      fetchActiveEvent(),
      db.from('evacuation_centers').select('id, name').order('name', { ascending: true }),
      db
        .from('households')
        .select('id, center_id, evacuee_status, household_members(id)')
        .eq('evacuee_status', 'Active'),
    ]);

    if (centersRes.error) throw centersRes.error;
    if (householdsRes.error) throw householdsRes.error;

    const centers = centersRes.data || [];
    const households = householdsRes.data || [];

    // Count evacuees per center
    const evacueesByCenter = new Map();
    centers.forEach((center) => evacueesByCenter.set(center.id, 0));

    let totalEvacuees = 0;
    let activeHouseholdCount = 0;
    households.forEach((h) => {
      if (!h.center_id || !evacueesByCenter.has(h.center_id)) return;
      const count = Math.max(1, h.household_members?.length || 0);
      totalEvacuees += count;
      activeHouseholdCount += 1;
      evacueesByCenter.set(h.center_id, evacueesByCenter.get(h.center_id) + count);
    });

    // Count distributed relief packs (issued stubs)
    let reliefQuery = db
      .from('relief_goods_stubs')
      .select('id', { count: 'exact', head: true })
      .eq('stub_issued', true);

    if (activeEvent?.id) {
      reliefQuery = reliefQuery.eq('event_id', activeEvent.id);
    }

    const reliefRes = await reliefQuery;
    if (reliefRes.error) throw reliefRes.error;

    const activeCenterCount = Array.from(evacueesByCenter.values()).filter((v) => v > 0).length;

    setText('event-name', activeEvent ? `Event: ${activeEvent.event_name} (${activeEvent.status})` : 'All Evacuation Operations');
    setText('total-evacuees', totalEvacuees.toLocaleString());
    setText('total-households', `${activeHouseholdCount.toLocaleString()} active households`);
    setText('relief-packs', (reliefRes.count ?? 0).toLocaleString());
    setText('total-centers', centers.length.toLocaleString());
    setText('active-centers', `${activeCenterCount} with evacuees`);
    setText('last-updated', `Updated ${new Date().toLocaleTimeString()}`);

    const labels = centers.map((c) => c.name);
    const values = centers.map((c) => evacueesByCenter.get(c.id) || 0);
    renderChart(labels, values);
  } catch (err) {
    console.error('Monitor load error:', err);
    showError(`Unable to load monitor data: ${err.message || 'Unknown error'}`);
  }
}

let refreshTimer = null;

function enterDashboard() {
  document.getElementById('login-screen').hidden = true;
  document.getElementById('dashboard').hidden = false;
  loadMonitorData();
  if (!refreshTimer) {
    refreshTimer = setInterval(loadMonitorData, REFRESH_INTERVAL_MS);
  }
}

document.getElementById('login-btn').addEventListener('click', enterDashboard);
document.getElementById('refresh-btn').addEventListener('click', loadMonitorData);
