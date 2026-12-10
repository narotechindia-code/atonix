document.getElementById('year').textContent = String(new Date().getFullYear());

const reveals = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.1 }
  );
  reveals.forEach((el) => observer.observe(el));
} else {
  reveals.forEach((el) => el.classList.add('visible'));
}

const SNIPPETS = {
  hosting: {
    title: 'GGUF BINARY PARSER & PROCESS GUARD',
    body: `// Zero-copy GGUF header metadata + Job Object isolation
model: "Qwen2.5-Coder-32B-Q4_K_M.gguf"
architecture: "qwen2" | context_length: 32768
runtime: "llama-server.exe (Vulkan0: RX 6750 XT)"
status: "Running on 127.0.0.1:8081 -> ready"`,
  },
  api: {
    title: 'OPENAI-COMPATIBLE LOCAL & LAN API',
    body: `curl http://192.168.1.45:8080/v1/chat/completions \\
  -H "Authorization: Bearer atonix_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "local-gguf",
    "messages": [{"role": "user", "content": "Hello ATONIX!"}],
    "stream": true
  }'`,
  },
  telemetry: {
    title: 'DYNAMIC HARDWARE TELEMETRY',
    body: `GPU: AMD Radeon RX 6750 XT (DXGI + AMD ADL)
  Utilization: 12% | Power: 8 W | Temp: 42 C (Hotspot: 43 C)
  VRAM Used: 1951 MB / 12242 MB (Windows PDH)
NVIDIA NVML: Dynamically loaded when NVIDIA GPU present
Unavailable Sensors: Reported honestly as N/A`,
  },
};

function selectPlatformTab(tabName) {
  document.querySelectorAll('.ptab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.ps-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.tab === tabName);
  });
  const snippet = SNIPPETS[tabName];
  if (snippet) {
    document.getElementById('ps-code-title').textContent = snippet.title;
    document.getElementById('ps-code-body').textContent = snippet.body;
  }
}

document.querySelectorAll('.ptab, .ps-item').forEach((el) => {
  el.addEventListener('click', () => selectPlatformTab(el.dataset.tab));
});

const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const mobileDrawer = document.getElementById('mobileDrawer');
if (mobileMenuBtn && mobileDrawer) {
  mobileMenuBtn.addEventListener('click', () => {
    const open = mobileDrawer.hasAttribute('hidden');
    if (open) {
      mobileDrawer.removeAttribute('hidden');
      mobileMenuBtn.setAttribute('aria-expanded', 'true');
    } else {
      mobileDrawer.setAttribute('hidden', '');
      mobileMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });
  mobileDrawer.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      mobileDrawer.setAttribute('hidden', '');
      mobileMenuBtn.setAttribute('aria-expanded', 'false');
    });
  });
}

// Cinematic 3D Depth-of-Field Slider for all 7 ATONIX versions
(function initDofSlider() {
  const cards = Array.from(document.querySelectorAll('.dof-card'));
  const dots = Array.from(document.querySelectorAll('.dof-dot'));
  const viewport = document.getElementById('dofViewport');
  const prevBtn = document.getElementById('dofPrev');
  const nextBtn = document.getElementById('dofNext');
  if (!cards.length) return;

  let active = 0;
  const total = cards.length;
  let timer = null;

  function render(offset = 0) {
    const spacing = window.innerWidth <= 1024 ? 230 : 340;
    cards.forEach((card, i) => {
      let diff = ((i - active - offset) % total + total) % total;
      if (diff > total / 2) diff -= total;

      if (offset === 0) {
        card.style.transform = '';
        card.style.filter = '';
        card.style.opacity = '';
        card.style.zIndex = '';
        card.classList.remove('is-active', 'is-prev', 'is-next', 'is-far-prev', 'is-far-next', 'is-hidden');
        if (diff === 0) card.classList.add('is-active');
        else if (diff === -1) card.classList.add('is-prev');
        else if (diff === 1) card.classList.add('is-next');
        else if (diff === -2) card.classList.add('is-far-prev');
        else if (diff === 2) card.classList.add('is-far-next');
        else card.classList.add('is-hidden');
      } else {
        const ad = Math.abs(diff);
        const tx = diff * spacing;
        const ty = Math.min(26, ad * 10);
        const tz = -ad * 120;
        const rotY = Math.max(-24, Math.min(24, -diff * 14));
        const scale = Math.max(0.55, 1 - ad * 0.16);
        const blur = Math.min(8, ad * 2.6);
        const opacity = ad > 2.6 ? 0 : Math.max(0.15, 1 - ad * 0.36);
        card.style.transform = `translate3d(calc(-50% + ${tx.toFixed(1)}px), ${ty.toFixed(1)}px, ${tz.toFixed(1)}px) rotateY(${rotY.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        card.style.filter = `blur(${blur.toFixed(2)}px)`;
        card.style.opacity = opacity.toFixed(3);
        card.style.zIndex = String(Math.round(20 - ad * 4));
      }
    });
    const nearest = ((active + Math.round(-offset)) % total + total) % total;
    dots.forEach((d, i) => d.classList.toggle('active', i === nearest));
  }

  function go(idx) {
    active = (idx + total) % total;
    render(0);
  }

  function startAuto() {
    stopAuto();
    timer = setInterval(() => go(active + 1), 4500);
  }
  function stopAuto() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  cards.forEach((c, i) => c.addEventListener('click', (e) => {
    if (i !== active) { e.preventDefault(); go(i); }
  }));
  dots.forEach((d, i) => d.addEventListener('click', () => go(i)));
  if (prevBtn) prevBtn.addEventListener('click', () => go(active - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => go(active + 1));

  if (viewport) {
    let dragStartX = 0;
    let currentDx = 0;
    let dragging = false;
    let dragged = false;
    let rafId = null;

    viewport.addEventListener('dragstart', (e) => e.preventDefault());

    viewport.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      dragged = false;
      dragStartX = e.clientX;
      currentDx = 0;
      viewport.classList.add('is-dragging');
      stopAuto();
    });

    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      currentDx = e.clientX - dragStartX;
      if (Math.abs(currentDx) > 8) dragged = true;
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (!dragging) return;
          const spacing = window.innerWidth <= 1024 ? 230 : 340;
          render(currentDx / spacing);
        });
      }
    });

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      viewport.classList.remove('is-dragging');
      const spacing = window.innerWidth <= 1024 ? 230 : 340;
      const step = Math.abs(currentDx) > 45 && Math.abs(currentDx / spacing) < 0.5
        ? (currentDx < 0 ? 1 : -1)
        : Math.round(-currentDx / spacing);
      currentDx = 0;
      go(active + step);
      startAuto();
    }

    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);

    viewport.addEventListener('click', (e) => {
      if (dragged) {
        e.preventDefault();
        e.stopPropagation();
        dragged = false;
      }
    }, true);

    viewport.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaX) > 18) {
        e.preventDefault();
        stopAuto();
        go(e.deltaX > 0 ? active + 1 : active - 1);
        startAuto();
      }
    }, { passive: false });

    viewport.addEventListener('mouseenter', stopAuto);
    viewport.addEventListener('mouseleave', () => { if (!dragging) startAuto(); });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') go(active - 1);
    if (e.key === 'ArrowRight') go(active + 1);
  });

  render();
  startAuto();
})();

// Dynamic GitHub Releases & updates.json hydration for all platform downloads + Patch Notes
(function () {
  const versionPill = document.getElementById('latestVersionPill');
  const openBtn = document.getElementById('openPatchNotesBtn');
  const closeBtn = document.getElementById('closePatchNotesBtn');
  const modal = document.getElementById('patchNotesModal');
  const titleEl = document.getElementById('patchNotesTitle');
  const bodyEl = document.getElementById('patchNotesBody');

  if (openBtn && modal) {
    openBtn.addEventListener('click', () => {
      modal.style.display = 'flex';
    });
  }
  if (closeBtn && modal) {
    closeBtn.addEventListener('click', () => {
      modal.style.display = 'none';
    });
  }
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.style.display = 'none';
    });
  }

  function applyManifest(version, notes, platforms) {
    if (versionPill && version) {
      versionPill.textContent = `Latest Release: v${version.replace(/^v/i, '')}`;
    }
    if (titleEl && version) {
      titleEl.textContent = `ATONIX v${version.replace(/^v/i, '')}`;
    }
    if (bodyEl && notes) {
      bodyEl.textContent = notes;
    }
    if (!platforms) return;
    document.querySelectorAll('[data-platform-link]').forEach((el) => {
      const key = el.getAttribute('data-platform-link');
      const info = key ? platforms[key] : null;
      if (info && info.url) {
        el.setAttribute('href', info.url);
        if (info.fileName) {
          el.setAttribute('download', info.fileName);
        }
        if (info.url.startsWith('http')) {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      }
    });
  }

  async function hydrateReleases() {
    try {
      const ghRes = await fetch('https://api.github.com/repos/narotechindia-code/atonix/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (ghRes.ok) {
        const rel = await ghRes.json();
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        const findAsset = (pred) => assets.find((a) => a && typeof a.name === 'string' && pred(a.name));
        const hostA = findAsset((n) => n.includes('Host') && n.endsWith('.exe'));
        const pcA = findAsset((n) => n.includes('ATONIX-PC') && n.endsWith('.zip'));
        const mobA = findAsset((n) => n.endsWith('.apk'));
        const cliA = findAsset((n) => n.includes('ATONIX-CLI') && n.endsWith('.zip'));
        const macA = findAsset((n) => n.endsWith('.dmg'));
        const linA = findAsset((n) => n.endsWith('.AppImage')) || findAsset((n) => n.endsWith('.deb'));
        const platforms = {};
        if (hostA) platforms['windows-host'] = { url: hostA.browser_download_url, fileName: hostA.name };
        if (pcA) platforms['windows-pc'] = { url: pcA.browser_download_url, fileName: pcA.name };
        if (mobA) platforms['android'] = { url: mobA.browser_download_url, fileName: mobA.name };
        if (cliA) platforms['cli'] = { url: cliA.browser_download_url, fileName: cliA.name };
        if (macA) platforms['macos-arm64'] = { url: macA.browser_download_url, fileName: macA.name };
        if (linA) platforms['linux-x64'] = { url: linA.browser_download_url, fileName: linA.name };
        applyManifest(rel.tag_name || '1.0.0', rel.body || 'Latest cross-platform ATONIX release.', platforms);
        return;
      }
    } catch (_) {}

    try {
      const res = await fetch('./updates.json', { cache: 'no-store' });
      if (res.ok) {
        const m = await res.json();
        applyManifest(m.version || '1.0.0', m.notes || '', m.platforms || {});
      }
    } catch (_) {}
  }

  hydrateReleases();
})();
