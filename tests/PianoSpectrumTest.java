package app.puyefolio.piano;

import java.util.Arrays;

public final class PianoSpectrumTest {
    public static void main(String[] args) {
        for (int rate : new int[]{48000, 44100, 16000}) {
            PianoSpectrum fft = new PianoSpectrum(rate);
            short[] samples = new short[rate / 32];
            for (double frequency : new double[]{110.0, 440.0, 523.251, 4186.009}) {
                for (int i = 0; i < fft.size + samples.length; i += samples.length) {
                    for (int j = 0; j < samples.length; j++) {
                        samples[j] = (short) (16384 * Math.sin(2 * Math.PI * frequency * (i + j) / rate));
                    }
                    byte[] bins = fft.frame(samples);
                    if (i < fft.size) continue;
                    int peak = 0;
                    for (int k = 1; k < bins.length; k++) {
                        if ((bins[k] & 255) > (bins[peak] & 255)) peak = k;
                    }
                    double db = (bins[peak] & 255) / 2.0 - 128;
                    if (Math.abs(frequency - peak * fft.binHz) > fft.binHz * 0.51 || db < -21 || db > -19) {
                        throw new AssertionError(rate + " Hz, " + frequency + " expected, got " +
                            peak * fft.binHz + " at " + db + " dB");
                    }
                }
            }
            Arrays.fill(samples, (short) 0);
            for (int i = 0; i < fft.size; i += samples.length) fft.frame(samples);
            for (byte bin : fft.frame(samples)) {
                if (bin != 0) throw new AssertionError("silence retained earlier notes");
            }
            System.out.println(rate + " Hz: pitch, level and silence OK");
        }
    }
}
