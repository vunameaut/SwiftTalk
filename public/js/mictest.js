import { t } from "./i18n.js";

export class MicTester {
  constructor({
    isVoiceActive = () => false,
    isVoiceMuted = () => false,
    getVoiceStream = () => null,
    getVoiceDeviceId = () => "",
    onVoiceDeviceChange = async () => {}
  } = {}) {
    this.isVoiceActive = isVoiceActive;
    this.isVoiceMuted = isVoiceMuted;
    this.getVoiceStream = getVoiceStream;
    this.getVoiceDeviceId = getVoiceDeviceId;
    this.onVoiceDeviceChange = onVoiceDeviceChange;

    this.stream = null;
    this.ownsStream = true;
    this.disabledVoiceAec = false;
    this.audioContext = null;
    this.analyser = null;
    this.microphone = null;
    this.playbackAudio = null;
    this.animationId = null;
    this.isActive = false;
    this.selectedDeviceId = "";

    this.modal = document.getElementById("micTestModal");
    this.closeBtn = document.getElementById("closeMicTest");
    this.stopBtn = document.getElementById("stopMicTest");
    this.audioLevel = document.getElementById("audioLevel");
    this.micPercent = document.getElementById("micPercent");
    this.micStatus = document.getElementById("micStatus");
    this.playbackToggle = document.getElementById("playbackToggle");
    this.deviceSelect = document.getElementById("micTestDeviceSelect");

    this._bindEvents();
  }

  _bindEvents() {
    this.closeBtn?.addEventListener("click", () => this.stop());
    this.stopBtn?.addEventListener("click", () => this.stop());
    this.modal?.addEventListener("click", (e) => {
      if (e.target === this.modal) {
        this.stop();
      }
    });

    this.playbackToggle?.addEventListener("change", (e) => {
      this._setPlayback(e.target.checked);
    });

    this.deviceSelect?.addEventListener("change", async (e) => {
      const nextId = e.target.value;
      this.selectedDeviceId = nextId;

      if (!this.isActive) return;

      if (!this.ownsStream && this.isVoiceActive()) {
        await this.onVoiceDeviceChange(nextId);
        await this.restart();
      } else {
        await this.restart();
      }
    });
  }

  async populateDevices() {
    if (!this.deviceSelect) return;

    this.deviceSelect.textContent = "";
    const defaultOpt = document.createElement("option");
    defaultOpt.value = "";
    defaultOpt.textContent = t("defaultDevice");
    this.deviceSelect.appendChild(defaultOpt);

    if (!navigator.mediaDevices?.enumerateDevices) return;

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === "audioinput");
      const current = this.selectedDeviceId;

      inputs.forEach((dev, idx) => {
        if (!dev.deviceId && !dev.label) return;
        const opt = document.createElement("option");
        opt.value = dev.deviceId;
        opt.textContent = dev.label || `Microphone ${idx + 1}`;
        this.deviceSelect.appendChild(opt);
      });

      if (current && inputs.some((d) => d.deviceId === current)) {
        this.deviceSelect.value = current;
      }
    } catch {
      // ignore enumeration errors
    }
  }

  _ensureAudioContextUnlocked() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.audioContext) {
      this.audioContext = new AudioCtx();
    }
    if (this.audioContext.state === "suspended") {
      this.audioContext.resume().catch(() => {});
    }
    return this.audioContext;
  }

  _createPlaybackAudio(stream) {
    const audio = document.createElement("audio");
    audio.playsInline = true;
    audio.autoplay = true;
    audio.volume = 0.85;
    audio.muted = true;
    audio.style.display = "none";
    audio.srcObject = stream;
    document.body.appendChild(audio);
    return audio;
  }

  _applySharedTrackAec(enableAec) {
    if (this.ownsStream || !this.stream) return;
    const track = this.stream.getAudioTracks()[0];
    if (track && typeof track.applyConstraints === "function") {
      track.applyConstraints({ echoCancellation: enableAec }).catch(() => {});
    }
  }

  _setPlayback(enabled) {
    if (!this.isActive || !this.playbackAudio) {
      return;
    }

    const wantPlayback = Boolean(enabled);
    this.playbackAudio.muted = !wantPlayback;

    if (!this.ownsStream) {
      this.disabledVoiceAec = wantPlayback;
      this._applySharedTrackAec(!wantPlayback);
    }

    if (wantPlayback) {
      const playPromise = this.playbackAudio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          if (this.isActive && this.playbackToggle?.checked) {
            this.micStatus.textContent = t("micTestPlaybackTapHint");
          }
        });
      }

      if (!this.ownsStream && this.isVoiceMuted()) {
        this.micStatus.textContent = t("micTestMutedInVoice");
      } else {
        this.micStatus.textContent = !this.ownsStream
          ? t("micTestInVoice")
          : t("micTestListening");
      }
    } else {
      this.micStatus.textContent = !this.ownsStream && this.isVoiceMuted()
        ? t("micTestMutedInVoice")
        : t("micTestVisualOnly");
    }
  }

  async restart() {
    this._cleanupAudio({ keepContext: true });
    this._ensureAudioContextUnlocked();
    await this._startCapture();
  }

  async start() {
    if (this.isActive) {
      this.modal?.classList.remove("hidden");
      return;
    }

    // Unlock AudioContext synchronously during user tap/click (critical for iOS/Android)
    this._ensureAudioContextUnlocked();

    if (this.isVoiceActive() && !this.selectedDeviceId) {
      this.selectedDeviceId = this.getVoiceDeviceId() || "";
    }

    this.modal?.classList.remove("hidden");
    this.micStatus.textContent = t("micTestInit");
    if (this.audioLevel) this.audioLevel.style.width = "0%";
    if (this.micPercent) this.micPercent.textContent = "0%";

    await this.populateDevices();
    await this._startCapture();
  }

  async _captureMicStream() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("UNSUPPORTED");
    }

    // Disable echoCancellation & noiseSuppression so browser AEC never silences loopback
    const baseConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: true
    };

    if (this.selectedDeviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: { ...baseConstraints, deviceId: { ideal: this.selectedDeviceId } }
        });
      } catch (err) {
        if (err?.name !== "OverconstrainedError" && err?.name !== "NotFoundError") {
          throw err;
        }
        this.selectedDeviceId = "";
      }
    }

    return navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
  }

  async _startCapture() {
    try {
      this.disabledVoiceAec = false;

      try {
        this.ownsStream = true;
        this.stream = await this._captureMicStream();
      } catch (captureErr) {
        const voiceStream = this.isVoiceActive() ? this.getVoiceStream() : null;
        if (voiceStream && voiceStream.getAudioTracks().some((tr) => tr.readyState === "live")) {
          this.ownsStream = false;
          this.stream = voiceStream;
          this.selectedDeviceId = this.getVoiceDeviceId() || "";
        } else {
          throw captureErr;
        }
      }

      await this.populateDevices();

      const ctx = this._ensureAudioContextUnlocked();
      if (!ctx) {
        this.micStatus.textContent = t("micTestUnsupported");
        return;
      }

      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }

      // Analyser only for visual level meter; audio playback goes through <audio> element
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.75;

      this.microphone = ctx.createMediaStreamSource(this.stream);
      this.microphone.connect(this.analyser);

      this.playbackAudio = this._createPlaybackAudio(this.stream);
      this.isActive = true;

      this._setPlayback(Boolean(this.playbackToggle?.checked));
      this._visualize();
    } catch (err) {
      console.error("Microphone test error:", err);
      this.isActive = false;
      this.micStatus.textContent =
        err?.message === "UNSUPPORTED" ? t("micTestUnsupported") : t("micTestError");
    }
  }

  _visualize() {
    if (!this.isActive || !this.analyser) return;

    const bufferLength = this.analyser.fftSize;
    const timeData = new Uint8Array(bufferLength);

    const update = () => {
      if (!this.isActive || !this.analyser) return;

      // Time-domain RMS works accurately on quiet mobile microphones
      this.analyser.getByteTimeDomainData(timeData);
      let sumSquares = 0;
      for (let i = 0; i < bufferLength; i++) {
        const sample = (timeData[i] - 128) / 128;
        sumSquares += sample * sample;
      }
      const rms = Math.sqrt(sumSquares / bufferLength);
      const pct = Math.min(100, Math.round(rms * 320));

      if (this.audioLevel) {
        this.audioLevel.style.width = `${pct}%`;
      }
      if (this.micPercent) {
        this.micPercent.textContent = `${pct}%`;
      }

      if (!this.ownsStream && this.isVoiceMuted()) {
        this.micStatus.textContent = t("micTestMutedInVoice");
      } else if (pct > 4 && !this.micStatus.textContent.includes(t("micTestPlaybackTapHint"))) {
        this.micStatus.textContent = t("micTestActiveLevel", { pct });
      }

      this.animationId = requestAnimationFrame(update);
    };

    update();
  }

  _cleanupAudio({ keepContext = false } = {}) {
    this.isActive = false;

    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }

    if (this.playbackAudio) {
      try {
        this.playbackAudio.pause();
        this.playbackAudio.srcObject = null;
        this.playbackAudio.remove();
      } catch {
        // ignore
      }
      this.playbackAudio = null;
    }

    if (this.disabledVoiceAec) {
      this._applySharedTrackAec(true);
      this.disabledVoiceAec = false;
    }

    if (this.microphone) {
      try {
        this.microphone.disconnect();
      } catch {
        // ignore
      }
      this.microphone = null;
    }

    if (this.stream) {
      if (this.ownsStream) {
        this.stream.getTracks().forEach((track) => track.stop());
      }
      this.stream = null;
    }

    if (!keepContext && this.audioContext) {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }

    this.analyser = null;
  }

  stop() {
    this._cleanupAudio({ keepContext: false });
    if (this.audioLevel) this.audioLevel.style.width = "0%";
    if (this.micPercent) this.micPercent.textContent = "0%";
    if (this.micStatus) this.micStatus.textContent = t("micTestStopped");
    this.modal?.classList.add("hidden");
  }
}
