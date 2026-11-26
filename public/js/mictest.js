import { t } from "./i18n.js";

export class MicTester {
  constructor({ isVoiceActive = () => false } = {}) {
    this.isVoiceActive = isVoiceActive;
    this.stream = null;
    this.audioContext = null;
    this.analyser = null;
    this.microphone = null;
    this.gainNode = null;
    this.animationId = null;
    this.isActive = false;
    this.selectedDeviceId = "";
    this.isConnectedToDest = false;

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
      this.selectedDeviceId = e.target.value;
      if (this.isActive) {
        await this.restart();
      }
    });
  }

  async populateDevices() {
    if (!this.deviceSelect || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((d) => d.kind === "audioinput");
      const current = this.selectedDeviceId;

      this.deviceSelect.textContent = "";
      const defaultOpt = document.createElement("option");
      defaultOpt.value = "";
      defaultOpt.textContent = t("defaultDevice");
      this.deviceSelect.appendChild(defaultOpt);

      inputs.forEach((dev, idx) => {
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

  _setPlayback(enabled) {
    if (!this.isActive || !this.gainNode || !this.audioContext) {
      return;
    }

    if (enabled && !this.isConnectedToDest) {
      this.gainNode.connect(this.audioContext.destination);
      this.isConnectedToDest = true;
      this.micStatus.textContent = t("micTestListening");
    } else if (!enabled && this.isConnectedToDest) {
      try {
        this.gainNode.disconnect(this.audioContext.destination);
      } catch {
        // ignore if already disconnected
      }
      this.isConnectedToDest = false;
      this.micStatus.textContent = t("micTestVisualOnly");
    }
  }

  async restart() {
    this._cleanupAudio();
    await this._startCapture();
  }

  async start() {
    if (this.isVoiceActive()) {
      this.modal?.classList.remove("hidden");
      this.micStatus.textContent = t("micTestStopVoiceFirst");
      return;
    }

    if (this.isActive) {
      this.modal?.classList.remove("hidden");
      return;
    }

    this.modal?.classList.remove("hidden");
    this.micStatus.textContent = t("micTestInit");
    await this._startCapture();
  }

  async _startCapture() {
    try {
      const constraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true
      };
      if (this.selectedDeviceId) {
        constraints.deviceId = { exact: this.selectedDeviceId };
      }

      this.stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      await this.populateDevices();

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioContext = new AudioCtx();
      if (this.audioContext.state === "suspended") {
        await this.audioContext.resume();
      }

      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.8;

      this.gainNode = this.audioContext.createGain();
      this.gainNode.gain.value = 0.78;

      this.microphone = this.audioContext.createMediaStreamSource(this.stream);
      this.microphone.connect(this.analyser);
      this.microphone.connect(this.gainNode);

      this.isConnectedToDest = false;
      this.isActive = true;

      if (this.playbackToggle?.checked) {
        this._setPlayback(true);
      } else {
        this.micStatus.textContent = t("micTestVisualOnly");
      }

      this._visualize();
    } catch (err) {
      console.error("Microphone test error:", err);
      this.isActive = false;
      this.micStatus.textContent = t("micTestError");
    }
  }

  _visualize() {
    if (!this.isActive || !this.analyser) return;

    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const update = () => {
      if (!this.isActive || !this.analyser) return;

      this.analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < bufferLength; i++) {
        sum += dataArray[i];
      }
      const average = sum / bufferLength;
      const pct = Math.min(100, Math.round((average / 128) * 100));

      if (this.audioLevel) {
        this.audioLevel.style.width = `${pct}%`;
      }
      if (this.micPercent) {
        this.micPercent.textContent = `${pct}%`;
      }

      if (pct > 6) {
        this.micStatus.textContent = t("micTestActiveLevel", { pct });
      }

      this.animationId = requestAnimationFrame(update);
    };

    update();
  }

  _cleanupAudio() {
    this.isActive = false;
    this.isConnectedToDest = false;

    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }

    if (this.gainNode) {
      try {
        this.gainNode.disconnect();
      } catch {
        // ignore
      }
      this.gainNode = null;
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
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    if (this.audioContext) {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }

    this.analyser = null;
  }

  stop() {
    this._cleanupAudio();
    if (this.audioLevel) this.audioLevel.style.width = "0%";
    if (this.micPercent) this.micPercent.textContent = "0%";
    if (this.micStatus) this.micStatus.textContent = t("micTestStopped");
    this.modal?.classList.add("hidden");
  }
}
