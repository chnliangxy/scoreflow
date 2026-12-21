package app.puyefolio.piano;

/** Blackman-windowed FFT. Only the piano frequency band leaves the recorder. */
final class PianoSpectrum {
    final int size;
    final double binHz;
    private final double[] history, window, re, im, cos, sin;
    private final int[] reversed;
    private final byte[] bins;
    private int cursor;

    PianoSpectrum(int rate) {
        size = rate >= 32000 ? 8192 : 4096;
        binHz = (double) rate / size;
        // Keep one extra neighbor for the follower's sub-bin peak interpolation.
        bins = new byte[(int) (4400 / binHz) + 2];
        history = new double[size];
        window = new double[size];
        re = new double[size];
        im = new double[size];
        cos = new double[size / 2];
        sin = new double[size / 2];
        reversed = new int[size];
        for (int i = 0; i < size; i++) {
            double angle = 2 * Math.PI * i / size;
            window[i] = 0.42 - 0.5 * Math.cos(angle) + 0.08 * Math.cos(2 * angle);
            reversed[i] = Integer.reverse(i) >>> (32 - Integer.numberOfTrailingZeros(size));
            if (i < size / 2) {
                cos[i] = Math.cos(angle);
                sin[i] = -Math.sin(angle);
            }
        }
    }

    byte[] frame(short[] pcm) {
        for (short sample : pcm) {
            history[cursor] = sample / 32768.0;
            cursor = (cursor + 1) & (size - 1);
        }
        for (int i = 0; i < size; i++) {
            re[reversed[i]] = history[(cursor + i) & (size - 1)] * window[i];
            im[reversed[i]] = 0;
        }
        for (int half = 1; half < size; half *= 2) {
            int stride = size / (2 * half);
            for (int base = 0; base < size; base += 2 * half) {
                for (int j = 0; j < half; j++) {
                    int a = base + j, b = a + half, k = j * stride;
                    double real = re[b] * cos[k] - im[b] * sin[k];
                    double imag = re[b] * sin[k] + im[b] * cos[k];
                    re[b] = re[a] - real;
                    im[b] = im[a] - imag;
                    re[a] += real;
                    im[a] += imag;
                }
            }
        }
        // Same dB scale as Web Audio, packed in half-dB steps from -128 dB.
        for (int i = 0; i < bins.length; i++) {
            double power = (re[i] * re[i] + im[i] * im[i]) / (size * size);
            double db = 10 * Math.log10(Math.max(1e-13, power));
            bins[i] = (byte) Math.min(255, Math.max(0, Math.round(2 * (db + 128))));
        }
        return bins;
    }
}
