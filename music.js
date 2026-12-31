/* =====================================================================
   MUSIC — quiet lofi tracks behind the game, chosen in Settings.
   ---------------------------------------------------------------------
   The tracks are our own: music/make.py computes every sound.
   P.settings.music is a track id, "mix" (all of them, shuffled) or "off";
   P.settings.musicVolume is 0 to 100. Separate from the sound effects.
   Plays only while the game is on screen and no ad is showing, and leaves
   music the player already has on (another app) alone until they pick a
   track here. Loaded after index.html's script.
   ===================================================================== */
"use strict";

const MUSIC_TRACKS = [
  ["rainy-window", "Rainy Window"], ["night-bus", "Night Bus"], ["slow-sunday", "Slow Sunday"], ["stargazing", "Stargazing"],
];

const Music = {
  audio: null, track: null, queue: [], touched: false, ad: false, yielding: false, fade: 0,
  get choice() { return P.settings.music || "mix"; },
  get level() { const v = P.settings.musicVolume; return (typeof v === "number" ? v : 60) / 100; },

  wanted() { return this.choice !== "off" && this.level > 0 && this.touched && !this.ad && !this.yielding && !document.hidden; },
  next() {
    if (this.choice !== "mix") return this.choice;
    if (!this.queue.length) {
      this.queue = MUSIC_TRACKS.map(t => t[0]).sort(() => Math.random() - .5);
      if (this.queue[0] === this.track) this.queue.push(this.queue.shift());     // never the same one twice
    }
    return this.queue.shift();
  },
  load(id) {
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.addEventListener("ended", () => { this.load(this.next()); this.sync(); });
    }
    this.track = id;
    this.audio.src = "music/" + id + ".mp3";
  },
  /* play or pause to match the settings and what is on screen */
  sync() {
    clearInterval(this.fade);
    if (!this.wanted()) { if (this.audio) this.audio.pause(); this.draw(); return; }
    if (!this.audio || (this.choice !== "mix" && this.track !== this.choice)) this.load(this.next());
    const audio = this.audio, to = this.level * .7;
    if (audio.paused) {
      audio.volume = 0;
      Promise.resolve(audio.play()).then(() => this.draw(), () => {});            // refused: the next tap tries again
    }
    this.fade = setInterval(() => {
      const gap = to - audio.volume;
      if (Math.abs(gap) < .03) { audio.volume = to; clearInterval(this.fade); } else audio.volume += Math.sign(gap) * .03;
    }, 60);
    this.draw();
  },
  choose(id) {
    P.settings.music = id;
    this.touched = true;
    this.yielding = false;
    persist(); this.sync();
  },
  setVolume(v) { P.settings.musicVolume = v; persist(); clearInterval(this.fade); if (this.audio && !this.audio.paused && v) this.audio.volume = v / 100 * .7; else this.sync(); },
  adShowing(on) { this.ad = on; this.sync(); },
  /* music from another app: let it be */
  notice() { try { this.yielding = !!(window.GridShiftDisk && window.GridShiftDisk.musicPlaying && window.GridShiftDisk.musicPlaying()); } catch (e) { this.yielding = false; } },

  draw() {
    const on = this.choice !== "off", list = document.getElementById("music-tracks");
    const toggle = document.getElementById("set-music");
    toggle.classList.toggle("on", on);
    toggle.setAttribute("aria-checked", String(on));
    document.getElementById("music-options").hidden = !on;
    document.getElementById("music-volume").value = Math.round(this.level * 100);
    const live = !!this.audio && !this.audio.paused;
    const now = live && this.choice === "mix" ? (MUSIC_TRACKS.find(t => t[0] === this.track) || [])[1] : "";
    document.getElementById("music-note").textContent = !on ? "Quiet lofi beats while you play"
      : this.yielding ? "Paused, because other music is playing" : now ? "Playing " + now : "Quiet lofi beats while you play";
    for (const b of list.children) {
      const chosen = b.dataset.track === this.choice;
      b.setAttribute("aria-pressed", String(chosen));
      b.classList.toggle("live", chosen && live);
    }
  },
  start() {
    const list = document.getElementById("music-tracks");
    for (const [id, name] of [["mix", "Mix of all"], ...MUSIC_TRACKS]) {
      const b = document.createElement("button");
      b.className = "track";
      b.dataset.track = id;
      b.innerHTML = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>' + name;
      b.addEventListener("click", () => this.choose(id));
      list.append(b);
    }
    let last = "mix";
    document.getElementById("set-music").addEventListener("click", () => {
      if (this.choice === "off") this.choose(last); else { last = this.choice; this.choose("off"); }
    });
    document.getElementById("music-volume").addEventListener("input", e => this.setVolume(Number(e.target.value)));
    // Browsers allow sound only after a tap; if one is refused, any later tap tries again.
    window.addEventListener("pointerup", () => { this.touched = true; if (this.wanted() && (!this.audio || this.audio.paused)) this.sync(); }, { passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { if (audioCtx) audioCtx.suspend(); } else this.notice();
      this.sync();
    });
    this.notice();
    this.draw();
  },
};
window.Music = Music;
Music.start();
