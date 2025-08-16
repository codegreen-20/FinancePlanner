// ---------- helpers ----------
const $ = (sel) => document.querySelector(sel);

// Rounded display (cards). Keep as-is if you like compact rupee values.
const fmtINR0 = (v) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

// Exact INR string for tooltips (no rounding; Indian grouping on integer only)
function formatExactINR(x) {
  const s = String(x);
  const [intPart, fracPart] = s.split('.');
  const grouped = Number(intPart).toLocaleString('en-IN');
  return fracPart ? `₹ ${grouped}.${fracPart}` : `₹ ${grouped}`;
}

const fmtPct = (v) => `${(v * 100).toFixed(2)}%`;

// Sync range <-> number inputs
const bindRangeToNumber = (rangeSel, numSel) => {
  const r = $(rangeSel), n = $(numSel);
  const sync = (src, dst) => () => { dst.value = src.value; };
  r.addEventListener('input', sync(r, n));
  n.addEventListener('input', sync(n, r));
};

bindRangeToNumber('#inflation_range', '#inflation_rate');
bindRangeToNumber('#return_range', '#expected_return_rate');

let chart;

// ---------- chart ----------
function renderChart(points, goal, lumpsum, sip) {
  const ctx = $('#chart').getContext('2d');

  const labels = points.map(p => `M${p.month}`);
  const corpus  = points.map(p => p.balance);
  const goalLine = points.map(() => goal);

  // Correct cumulative contributions & returns:
  // contrib[i] = lumpsum + sip*(i+1)
  const returns = points.map((_, i) => {
    const contribSoFar = lumpsum + sip * (i + 1);
    return corpus[i] - contribSoFar;
  });

  if (chart) chart.destroy();
  chart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Projected Corpus',
          data: corpus,
          borderWidth: 3,
          borderColor: '#6ee7ff',
          backgroundColor: 'rgba(110,231,255,0.10)',
          tension: 0.25,
          pointRadius: 0,
          fill: false,
        },
        {
          label: 'Inflated Goal',
          data: goalLine,
          borderWidth: 3,
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245,158,11,0.10)',
          borderDash: [8,6],
          tension: 0,
          pointRadius: 0,
          fill: false,
        },
        {
          label: 'Return Amount',
          data: returns,
          borderWidth: 3,
          borderColor: '#c084fc',
          backgroundColor: 'rgba(192,132,252,0.18)',
          borderDash: [2,2],
          tension: 0.2,
          pointRadius: 0,
          fill: true,
        }
      ]
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          labels: {
            color: '#e8eaf6',
            font: { size: 15, weight: 'bold', family: 'Inter, system-ui, sans-serif' },
            padding: 18
          },
          align: 'end',
        },
        tooltip: {
          backgroundColor: 'rgba(30,32,60,0.95)',
          borderColor: '#6ee7ff',
          borderWidth: 1.5,
          titleColor: '#6ee7ff',
          bodyColor: '#e8eaf6',
          cornerRadius: 8,
          padding: 12,
          callbacks: {
            title: (items) => items.length ? `Month ${items[0].dataIndex + 1}` : '',
            label: (ctx) => {
              const dsLabel = ctx.dataset.label || '';
              const v = ctx.parsed.y;
              return `${dsLabel}: ${formatExactINR(v)}`;
            }
          }
        }
      },
      layout: {
        padding: 24
      },
      scales: {
        x: {
          ticks: { color: '#b6b8d6', font: { size: 13 } },
          grid: { color: 'rgba(255,255,255,0.04)' },
        },
        y: {
          ticks: {
            color: '#b6b8d6',
            font: { size: 13 },
            callback: (val) => Number(val).toLocaleString('en-IN')
          },
          grid: { color: 'rgba(255,255,255,0.04)' },
        }
      },
      elements: {
        line: { borderJoinStyle: 'round' },
        point: { radius: 0 }
      },
      backgroundColor: 'rgba(15,16,33,0.95)',
    }
  });
}

// ---------- calc + UI ----------
async function calculate(e){
  e?.preventDefault();
  const payload = {
    target_price: parseFloat($('#target_price').value || '0'),
    years: parseInt($('#years').value || '0', 10),
    months: parseInt($('#months').value || '0', 10),
    inflation_rate: parseFloat($('#inflation_rate').value || '0'),
    expected_return_rate: parseFloat($('#expected_return_rate').value || '0'),
    lumpsum: parseFloat($('#lumpsum').value || '0')
  };

  try {
    const res = await fetch('/api/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(()=>({detail:'Unknown error'}));
      throw new Error(err.detail || 'Request failed');
    }
    const data = await res.json();

    // Card values (compact display)
    $('#today_price').textContent        = fmtINR0(data.today_price);
    $('#inflated_goal').textContent      = fmtINR0(data.inflated_goal);
    $('#required_sip').textContent       = fmtINR0(data.required_sip);
    $('#months_label').textContent       = `${data.months} months`;
    $('#total_contributions').textContent= fmtINR0(data.total_contributions);
    $('#projected_value').textContent    = fmtINR0(data.projected_value);
    $('#return_amount').textContent      = fmtINR0(data.return_amount);

    // Surplus / shortfall coloring
    const s = data.surplus_or_shortfall;
    const el = $('#surplus_shortfall');
    el.textContent = `${s >= 0 ? '+' : ''}${fmtINR0(Math.abs(s)).replace('₹','₹')}`;
    el.style.color = s >= 0 ? 'var(--ok)' : 'var(--warn)';

    // Chart with exact hover values
    renderChart(data.schedule, data.inflated_goal, payload.lumpsum, data.required_sip);
  } catch (err) {
    alert(`Error: ${err.message}`);
  }
}

$('#planner-form').addEventListener('submit', calculate);
window.addEventListener('DOMContentLoaded', calculate);  // run once on load
