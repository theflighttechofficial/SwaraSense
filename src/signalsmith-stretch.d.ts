// signalsmith-stretch ships no type declarations; src/studio/audio/stretch.ts types the node it returns.
declare module 'signalsmith-stretch' {
  const SignalsmithStretch: (ctx: BaseAudioContext, opts?: AudioWorkletNodeOptions) => Promise<AudioWorkletNode>;
  export default SignalsmithStretch;
}
