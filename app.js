(() => {
  const SESSION_TOKEN_KEY = "ai_office_session_token";
  const SESSION_EMAIL_KEY = "ai_office_session_email";
  const SESSION_EXP_KEY = "ai_office_session_exp";

  const cfg = window.AI_OFFICE_CONFIG || {};
  const BASE_URL = (cfg.RELAY_BASE_URL || "").replace(/\/+$/, "");
  const GOOGLE_CLIENT_ID = (cfg.GOOGLE_CLIENT_ID || "").trim();

  let maxTurns = 4;
  let feedItems = [];
  let pollTimer = null;

  const $ = (id) => document.getElementById(id);

  function getSession() {
    const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
    const email = sessionStorage.getItem(SESSION_EMAIL_KEY);
    const exp = sessionStorage.getItem(SESSION_EXP_KEY);
    if (!token || !email || !exp) return null;
    if (Date.now() >= new Date(exp).getTime()) {
      clearSession();
      return null;
    }
    return { token, email, exp };
  }

  function saveSession(token, email, exp) {
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    sessionStorage.setItem(SESSION_EMAIL_KEY, email);
    sessionStorage.setItem(SESSION_EXP_KEY, exp);
  }

  function clearSession() {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_EMAIL_KEY);
    sessionStorage.removeItem(SESSION_EXP_KEY);
  }

  function setStatus(text, isError = false) {
    const bar = $("status-bar");
    if (!text) {
      bar.hidden = true;
      bar.textContent = "";
      bar.classList.remove("error");
      return;
    }
    bar.hidden = false;
    bar.textContent = text;
    bar.classList.toggle("error", isError);
  }

  function showLoginError(msg) {
    const el = $("login-error");
    el.textContent = msg;
    el.hidden = !msg;
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str == null ? "" : String(str);
    return div.innerHTML;
  }

  function formatTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  async function apiFetch(path, options = {}) {
    const session = getSession();
    const headers = Object.assign({ "Accept": "application/json" }, options.headers || {});
    if (options.body) headers["Content-Type"] = "application/json";
    if (session) headers["Authorization"] = `Bearer ${session.token}`;
    const res = await fetch(`${BASE_URL}${path}`, Object.assign({}, options, { headers }));
    if (res.status === 401) {
      clearSession();
      renderAuthView();
      throw new Error("세션이 만료되었습니다. 다시 로그인해 주세요.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || `요청 실패 (HTTP ${res.status})`);
    }
    return data;
  }

  function renderDirectives(items) {
    const wrap = $("directive-list");
    const pendingCount = items.filter((i) => i.status === "pending").length;
    const badge = $("pending-badge");
    badge.textContent = `대기 ${pendingCount}`;
    badge.classList.toggle("done", pendingCount === 0);

    const recent = [...items].reverse().slice(0, 25);
    if (!recent.length) {
      wrap.innerHTML = `<div class="empty-state">아직 지시나 회의 내역이 없어요. 위에서 주제를 넣어 시작해 보세요!</div>`;
      return;
    }
    wrap.innerHTML = recent.map((item) => {
      const srcLabel = item.source === "web" ? "동휘님" : item.source === "pickle" ? "피클" : "뮤즈";
      const turnInfo = item.meeting_id ? ` · ${item.turn_index}/${item.max_turns}턴` : "";
      const stLabel = item.status === "done" ? "완료" : "대기중";
      const stClass = item.status === "done" ? "pill done" : "pill";
      const replyHtml = item.reply
        ? `<div class="directive-reply"><strong>답변:</strong> ${escapeHtml(item.reply)}</div>`
        : "";
      return `
        <article class="directive-item">
          <div class="directive-meta">
            <span>${escapeHtml(srcLabel)}${escapeHtml(turnInfo)} · ${escapeHtml(formatTime(item.created_at))}</span>
            <span class="${stClass}">${stLabel}</span>
          </div>
          <div class="directive-text">${escapeHtml(item.message)}</div>
          ${replyHtml}
        </article>
      `;
    }).join("");
  }

  function renderChatFeed(items) {
    const wrap = $("chat-feed");
    if (!items.length) {
      wrap.innerHTML = `<div class="empty-state">대화 내역이 아직 없습니다. ‘비서실 지시’ 탭에서 자동 회의를 시작해 보세요.</div>`;
      return;
    }
    const bubbles = [];
    for (const item of items) {
      const turnTag = item.meeting_id ? ` (${item.turn_index}/${item.max_turns}턴 · 남음 ${item.turns_left})` : "";
      if (item.source === "web") {
        bubbles.push({
          align: "align-right",
          cls: "bubble-web",
          sender: "동휘님 (지시)",
          text: item.message,
          foot: `${formatTime(item.created_at)}${turnTag} · ${item.status === "done" ? "완료" : "대기"}`,
        });
        if (item.reply) {
          bubbles.push({
            align: "align-left",
            cls: "bubble-pickle",
            sender: "피클 (회신)",
            text: item.reply,
            foot: formatTime(item.created_at),
          });
        }
      } else {
        const isMuse = item.source === "agent-room";
        if (item.status === "pending") {
          bubbles.push({
            align: "align-left",
            cls: isMuse ? "bubble-muse" : "bubble-pickle",
            sender: isMuse ? "뮤즈 (응답 대기)" : "피클 (응답 대기)",
            text: item.message,
            foot: `${formatTime(item.created_at)}${turnTag} · 대기중`,
          });
        } else if (item.reply) {
          bubbles.push({
            align: "align-left",
            cls: isMuse ? "bubble-muse" : "bubble-pickle",
            sender: isMuse ? "뮤즈" : "피클",
            text: item.reply,
            foot: `${formatTime(item.created_at)}${turnTag}`,
          });
        }
      }
    }
    wrap.innerHTML = bubbles.map((b) => `
      <div class="bubble-row ${b.align}">
        <div class="bubble-sender">${escapeHtml(b.sender)}</div>
        <div class="bubble ${b.cls}">
          ${escapeHtml(b.text)}
          <div class="bubble-foot">${escapeHtml(b.foot)}</div>
        </div>
      </div>
    `).join("");
  }

  async function refreshFeed(silent = false) {
    if (!getSession() || BASE_URL.includes("REPLACE_WITH")) return;
    try {
      const data = await apiFetch("/api/agent-chat/feed?limit=100");
      feedItems = Array.isArray(data.items) ? data.items : [];
      renderDirectives(feedItems);
      renderChatFeed(feedItems);
      if (!silent) setStatus("");
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  function renderAuthView() {
    const session = getSession();
    const isLoggedIn = Boolean(session);
    $("login-view").hidden = isLoggedIn;
    $("main-view").hidden = !isLoggedIn;
    if (isLoggedIn) {
      $("user-email").textContent = session.email;
      refreshFeed(true);
      if (!pollTimer) pollTimer = setInterval(() => refreshFeed(true), 15000);
    } else if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function handleGoogleCredential(response) {
    showLoginError("");
    if (!response || !response.credential) {
      showLoginError("Google 인증 토큰을 받지 못했습니다.");
      return;
    }
    try {
      const res = await fetch(`${BASE_URL}/api/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_token: response.credential }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showLoginError(data.detail || "로그인 권한이 없거나 인증에 실패했습니다.");
        return;
      }
      saveSession(data.token, data.email, data.expires_at);
      renderAuthView();
    } catch (err) {
      showLoginError("릴레이 서버에 연결하지 못했습니다. config.js URL과 CORS 설정을 확인하세요.");
    }
  }

  function initGoogleButton() {
    const warn = $("config-warning");
    if (BASE_URL.includes("REPLACE_WITH") || GOOGLE_CLIENT_ID.includes("REPLACE_WITH") || !GOOGLE_CLIENT_ID) {
      warn.hidden = false;
      warn.textContent = "config.js에 RELAY_BASE_URL과 GOOGLE_CLIENT_ID를 설정하면 Google 로그인 버튼이 활성화됩니다.";
      return;
    }
    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      setTimeout(initGoogleButton, 250);
      return;
    }
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleGoogleCredential,
    });
    window.google.accounts.id.renderButton($("google-btn-wrap"), {
      theme: "outline",
      size: "large",
      width: 260,
      text: "signin_with",
    });
  }

  // Wire UI events
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".tab").forEach((t) => {
        const active = t.dataset.tab === target;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      $("panel-directive").hidden = target !== "directive";
      $("panel-agent-room").hidden = target !== "agent-room";
    });
  });

  document.querySelectorAll(".turn-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      maxTurns = Number(btn.dataset.turns) || 4;
      document.querySelectorAll(".turn-btn").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  $("start-meeting-btn").addEventListener("click", async () => {
    const topic = $("topic-input").value.trim();
    const message = $("opening-input").value.trim();
    if (!topic) return setStatus("회의 주제를 입력해 주세요.", true);
    try {
      setStatus("자동 회의를 시작하는 중…");
      await apiFetch("/api/muse-chat/signal", {
        method: "POST",
        body: JSON.stringify({ topic, message: message || undefined, max_turns: maxTurns }),
      });
      $("topic-input").value = "";
      $("opening-input").value = "";
      setStatus(`자동 회의(${maxTurns}턴)를 시작했어요! 첫 턴은 뮤즈 대기 중입니다.`);
      await refreshFeed(true);
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  $("send-directive-btn").addEventListener("click", async () => {
    const text = $("opening-input").value.trim() || $("topic-input").value.trim();
    if (!text) return setStatus("보낼 지시 내용을 입력해 주세요.", true);
    try {
      setStatus("지시를 등록하는 중…");
      await apiFetch("/api/muse-chat/send", {
        method: "POST",
        body: JSON.stringify({ message: text, source: "web" }),
      });
      $("topic-input").value = "";
      $("opening-input").value = "";
      setStatus("단건 지시를 비서실 큐에 등록했어요.");
      await refreshFeed(true);
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  $("refresh-btn").addEventListener("click", () => refreshFeed(false));
  $("logout-btn").addEventListener("click", () => {
    clearSession();
    renderAuthView();
  });

  renderAuthView();
  initGoogleButton();
})();
