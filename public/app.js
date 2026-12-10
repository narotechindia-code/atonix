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
