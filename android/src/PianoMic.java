package app.puyefolio.piano;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.ArrayDeque;

public final class PianoMic {
    static final int REQUEST = 101;
    private static final String PERMISSION = Manifest.permission.RECORD_AUDIO;
    private final Activity activity;
    private final WebView web;
    private final String origin;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile int active;
    private boolean requesting, visible, resumed, started;

    PianoMic(Activity activity, WebView web, String origin) {
        this.activity = activity;
        this.web = web;
        this.origin = origin;
    }

    // JavascriptInterface calls arrive on a WebView thread. Serialize state changes
    // with permission callbacks and activity lifecycle events on the main thread.
    @JavascriptInterface public void start(int id) {
        activity.runOnUiThread(() -> {
            if (!visible || !origin.equals(web.getUrl()) || id <= 0) return;
            active = id;
            started = false;
            if (allowed()) {
                beginIfReady();
            } else {
                web.evaluateJavascript("window.__folioAudio?.(" + id + ",'permission')", null);
                if (requesting) return;
                requesting = true;
                activity.requestPermissions(new String[]{PERMISSION}, REQUEST);
            }
        });
    }

    @JavascriptInterface public void stop(int id) {
        activity.runOnUiThread(() -> {
            if (active == id) active = 0;
        });
    }

    private boolean allowed() {
        return activity.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED;
    }

    void permissionResult() {
        requesting = false;
        if (active == 0) return;
        if (allowed()) beginIfReady();
        else error(active, "denied");
    }

    void resume() {
        visible = resumed = true;
        beginIfReady();
    }

    void pause() { resumed = false; }

    void background() {
        visible = resumed = false;
        active = 0;
    }

    void destroy() {
        background();
        worker.shutdownNow();
    }

    private void beginIfReady() {
        int id = active;
        if (id == 0 || started || requesting || !resumed) return;
        started = true;
        web.evaluateJavascript("window.__folioAudio?.(" + id + ",'starting')", null);
        worker.execute(() -> capture(id));
    }

    private void error(int id, String code) {
        activity.runOnUiThread(() -> {
            if (active != id) return;
            active = 0;
            web.evaluateJavascript("window.__folioAudio?.(" + id + ",'" + code + "')", null);
        });
    }

    private void capture(int id) {
        String problem = "init";
        for (int source : new int[]{MediaRecorder.AudioSource.MIC, MediaRecorder.AudioSource.VOICE_RECOGNITION}) {
            for (int rate : new int[]{48000, 44100, 16000}) {
                if (active != id) return;
                AudioRecord recorder = null;
                try {
                    int mono = AudioFormat.CHANNEL_IN_MONO, format = AudioFormat.ENCODING_PCM_16BIT;
                    int min = AudioRecord.getMinBufferSize(rate, mono, format);
                    if (min <= 0) continue;
                    recorder = new AudioRecord(source, rate, mono, format, Math.max(min * 2, 16384));
                    if (recorder.getState() != AudioRecord.STATE_INITIALIZED || active != id) continue;
                    recorder.startRecording();
                    if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                        problem = "start";
                        continue;
                    }
                    String result = read(id, recorder);
                    if (result == null) return;
                    problem = result;
                    if (!"read".equals(result)) {
                        error(id, result);
                        return;
                    }
                } catch (SecurityException e) {
                    error(id, allowed() ? "restricted" : "denied");
                    return;
                } catch (RuntimeException e) {
                    problem = "start";
                } finally {
                    if (recorder != null) recorder.release();
                }
            }
        }
        error(id, problem);
    }

    // Keep up to 375 ms of spectra while the UI is painting. Drain one
    // batch per WebView callback instead of dropping every intervening frame.
    private final class FrameQueue {
        private final int id;
        private final ArrayDeque<String> pending = new ArrayDeque<>();
        private boolean scheduled;
        FrameQueue(int id) { this.id = id; }
        synchronized void offer(String frame) {
            if (pending.size() == 12) pending.removeFirst();
            pending.addLast(frame);
            if (scheduled) return;
            scheduled = true;
            activity.runOnUiThread(this::drain);
        }
        private void drain() {
            StringBuilder script = new StringBuilder();
            synchronized (this) {
                if (active != id || pending.isEmpty()) {
                    scheduled = false;
                    return;
                }
                while (!pending.isEmpty()) script.append(pending.removeFirst()).append(';');
            }
            web.evaluateJavascript(script.toString(), ignored -> drain());
        }
    }

    private String read(int id, AudioRecord recorder) {
        int rate = recorder.getSampleRate();
        short[] block = new short[rate / 32];
        PianoSpectrum spectrum = new PianoSpectrum(rate);
        FrameQueue frames = new FrameQueue(id);
        long samples = 0;
        long startMs = SystemClock.elapsedRealtime();
        long lastRead = SystemClock.elapsedRealtime();
        int filled = 0, silent = 0;
        while (active == id) {
            int n = recorder.read(block, filled, block.length - filled, AudioRecord.READ_NON_BLOCKING);
            long now = SystemClock.elapsedRealtime();
            if (n < 0 || (n == 0 && now - lastRead > 1200)) return "read";
            if (n == 0) {
                SystemClock.sleep(6);
                continue;
            }
            lastRead = now;
            filled += n;
            if (filled < block.length) continue;
            filled = 0;
            int peak = 0;
            for (short sample : block) peak = Math.max(peak, Math.abs((int) sample));
            silent = peak == 0 ? silent + 1 : 0;
            if (silent > 0 && silent % 32 == 0) {
                String reason = silenceReason(recorder);
                if (reason != null) return reason;
            }
            byte[] bins = spectrum.frame(block);
            // The sample clock stays regular even when Android delivers bursts.
            samples += block.length;
            double timeMs = startMs + samples * 1000.0 / rate;
            String data = Base64.encodeToString(bins, Base64.NO_WRAP);
            String js = "window.__folioAudio?.(" + id + ",'frame','" + data + "'," +
                spectrum.binHz + "," + timeMs + "," + peak + ")";
            frames.offer(js);
        }
        return null;
    }

    private String silenceReason(AudioRecord recorder) {
        if (!allowed()) return "denied";
        try {
            AudioManager manager = activity.getSystemService(AudioManager.class);
            if (manager != null && manager.isMicrophoneMute()) return "muted";
            if (Build.VERSION.SDK_INT >= 29) {
                android.media.AudioRecordingConfiguration config = recorder.getActiveRecordingConfiguration();
                if (config != null && config.isClientSilenced()) return "silenced";
            }
        } catch (RuntimeException ignored) {
            // Some Android builds do not expose recording diagnostics.
        }
        return null;
    }
}
