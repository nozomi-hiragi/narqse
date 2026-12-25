// マイクの生の音を、AudioContextのサンプル番号を付けて画面側へ送る。
class NarqseCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      const samples = channel.slice();
      this.port.postMessage({ frame: currentFrame, samples }, [samples.buffer]);
    }
    return true;
  }
}

registerProcessor("narqse-capture", NarqseCapture);
