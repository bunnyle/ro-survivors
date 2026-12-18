import { PARTY_MAX_PACKET } from "../../standalone-party-protocol.js";
import { encode, decode } from "./signal.js";

// A reliable ordered channel needs only one partial message per peer.
const CHUNK = 16384;
const encoder = new TextEncoder(), decoder = new TextDecoder("utf-8", { fatal: true });
export function wire(channel, receive, stop) {
  let parts = [], size = 0, last = Date.now(), count = 0, volume = 0;
  channel.binaryType = "arraybuffer";
  channel.onmessage = ({ data }) => {
    if (Date.now() - last >= 1000) { last = Date.now(); count = volume = 0; }
    if (!(data instanceof ArrayBuffer) || data.byteLength < 2 || data.byteLength > CHUNK + 1 ||
        ++count > 512 || (volume += data.byteLength) > 4 * 1024 * 1024) return stop();
    const [more] = new Uint8Array(data,0,1);
    if (more > 1 || more && data.byteLength !== CHUNK + 1 || (size += data.byteLength - 1) > PARTY_MAX_PACKET) return stop();
    parts.push(new Uint8Array(data,1));
    if (more) return;
    const whole = new Uint8Array(size);
    parts.forEach((chunk,i) => whole.set(chunk, i * CHUNK));
    parts = []; size = 0;
    try {
      const m = JSON.parse(decoder.decode(whole));
      if (!m || typeof m.t !== "string" || m.t.length > 24) return stop();
      receive(m);
    } catch { stop(); }
  };
  return event => {
    if (channel.readyState !== "open") return false;
    const bytes = encoder.encode(JSON.stringify(event));
    if (bytes.length > PARTY_MAX_PACKET || channel.bufferedAmount > 4 * 1024 * 1024) { stop(); return false; }
    try {
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const part = bytes.subarray(i, i+CHUNK), frame = new Uint8Array(part.length + 1);
        frame[0] = Number(i + CHUNK < bytes.length);
        frame.set(part,1);
        channel.send(frame);
      }
      return true;
    } catch { stop(); return false; }
  };
}

export function createTransport({ open, close }, Peer = RTCPeerConnection) {
  const pc = new Peer({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  let dc, peer, tag, stopped = false, wait, failure;
  const expires = setTimeout(() => stop("連線碼逾時，請重新產生。"), 120000);
  function stop(reason = "連線已結束。") {
    if (stopped) return;
    stopped = true;
    clearTimeout(expires);
    clearTimeout(failure);
    wait?.();
    if (dc) {
      dc.onmessage = dc.onclose = dc.onopen = dc.onerror = null;
      dc.close();
    }
    pc.ondatachannel = pc.onconnectionstatechange = null;
    pc.close();
    peer?.drop();
    close(reason);
  }
  function bind(channel) {
    if (stopped || dc || channel.label !== "ro3" || !channel.ordered || channel.maxRetransmits != null ||
        channel.maxPacketLifeTime != null) { channel.close(); stop(); return; }
    dc = channel;
    const send = wire(dc, m => peer?.receive(m), () => stop("連線資料不符規格或超過上限。"));
    dc.onclose = dc.onerror = () => stop("對方已離線。");
    dc.onopen = () => {
      if (peer || stopped) return;
      clearTimeout(expires);
      peer = open(send);
    };
    if (dc.readyState === "open") dc.onopen();
  }
  pc.ondatachannel = e => bind(e.channel);
  pc.onconnectionstatechange = () => {
    clearTimeout(failure);
    if (["failed", "closed"].includes(pc.connectionState)) stop("直連失敗，請檢查雙方的網路，或換個網路再試。");
    if (pc.connectionState === "disconnected") failure = setTimeout(() => stop("連線中斷。"), 10000);
  };
  function gathered() {
    if (pc.iceGatheringState === "complete" || stopped) return;
    return new Promise(done => {
      const timer = setTimeout(() => wait(), 7000);
      wait = () => {
        clearTimeout(timer);
        pc.onicegatheringstatechange = wait = null;
        done();
      };
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === "complete") wait(); };
    });
  }
  return {
    stop,
    async generate(offer) {
      if (offer === undefined) bind(pc.createDataChannel("ro3", { ordered: true }));
      else {
        const remote = await decode(offer);
        tag = remote.tag;
        await pc.setRemoteDescription(remote.description);
      }
      await pc.setLocalDescription();
      await gathered();
      if (stopped) throw Error("連線已取消。");
      const result = await encode(pc.localDescription.sdp, tag);
      tag = result.tag;
      return result.code;
    },
    async accept(answer) {
      if (!tag || pc.signalingState !== "have-local-offer") throw Error("請重新產生邀請碼。");
      const remote = await decode(answer, tag);
      await pc.setRemoteDescription(remote.description);
    },
  };
}
