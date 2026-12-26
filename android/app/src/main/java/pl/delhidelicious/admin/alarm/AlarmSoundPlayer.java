package pl.delhidelicious.admin.alarm;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import androidx.annotation.Nullable;
import pl.delhidelicious.admin.R;

/**
 * Plays continuous looping alarm audio on USAGE_ALARM without multi-second silence gaps.
 * Synthesizes crisp PCM chime loops via AudioTrack (MODE_STATIC) for built-in presets
 * and loops the bundled alarm MP3 via MediaPlayer for music/custom presets.
 */
public final class AlarmSoundPlayer {

    private static final int SAMPLE_RATE = 22050;

    private final Context context;
    @Nullable
    private AudioTrack audioTrack;
    @Nullable
    private MediaPlayer mediaPlayer;
    private String currentSignature = "";
    private float currentLevel = 0.95f;

    public AlarmSoundPlayer(Context context) {
        this.context = context.getApplicationContext();
    }

    public static String normalizeSound(@Nullable String raw) {
        if (raw == null) return "digital-beeps";
        String trimmed = raw.trim();
        if ("digital-beeps".equals(trimmed)
            || "high-chime".equals(trimmed)
            || "modulating-siren".equals(trimmed)
            || "alarm-drum-bass".equals(trimmed)) {
            return trimmed;
        }
        if (trimmed.startsWith("alert-sounds/")) {
            return "alarm-drum-bass";
        }
        return "digital-beeps";
    }

    public synchronized boolean isPlaying() {
        if (audioTrack != null) {
            try {
                if (audioTrack.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) return true;
            } catch (Exception ignored) {}
        }
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) return true;
            } catch (Exception ignored) {}
        }
        return false;
    }

    public synchronized void startContinuous(@Nullable String rawSound, int volumePct, boolean escalated) {
        String sound = normalizeSound(rawSound);
        float level = Math.max(0.10f, Math.min(1.0f, (escalated ? 100 : volumePct) / 100f));
        String signature = sound + "|" + escalated;

        if (isPlaying() && signature.equals(currentSignature)) {
            if (Math.abs(level - currentLevel) > 0.02f) {
                currentLevel = level;
                applyVolume(level);
            }
            return;
        }

        stop();
        currentSignature = signature;
        currentLevel = level;

        if ("alarm-drum-bass".equals(sound)) {
            startMediaPlayerLoop(level);
            return;
        }

        if (!startPcmLoop(sound, escalated, level)) {
            // Fallback to bundled continuous MP3 if hardware AudioTrack fails
            startMediaPlayerLoop(level);
        }
    }

    public synchronized void stop() {
        currentSignature = "";
        if (audioTrack != null) {
            try {
                audioTrack.pause();
            } catch (Exception ignored) {}
            try {
                audioTrack.flush();
            } catch (Exception ignored) {}
            try {
                audioTrack.stop();
            } catch (Exception ignored) {}
            try {
                audioTrack.release();
            } catch (Exception ignored) {}
            audioTrack = null;
        }
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
            } catch (Exception ignored) {}
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
    }

    private void applyVolume(float level) {
        if (audioTrack != null) {
            try {
                audioTrack.setVolume(level);
            } catch (Exception ignored) {}
        }
        if (mediaPlayer != null) {
            try {
                mediaPlayer.setVolume(level, level);
            } catch (Exception ignored) {}
        }
    }

    private boolean startPcmLoop(String sound, boolean escalated, float level) {
        try {
            short[] pcm = buildLoopPcm(sound, escalated);
            if (pcm.length == 0) return false;

            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            AudioFormat format = new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(SAMPLE_RATE)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build();

            AudioTrack track = new AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(format)
                .setBufferSizeInBytes(pcm.length * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build();

            if (track.getState() != AudioTrack.STATE_INITIALIZED) {
                track.release();
                return false;
            }

            int written = track.write(pcm, 0, pcm.length);
            if (written != pcm.length) {
                track.release();
                return false;
            }

            int loopStatus = track.setLoopPoints(0, pcm.length, -1);
            if (loopStatus != AudioTrack.SUCCESS) {
                track.release();
                return false;
            }

            track.setVolume(level);
            track.play();
            audioTrack = track;
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void startMediaPlayerLoop(float level) {
        try (AssetFileDescriptor afd = context.getResources().openRawResourceFd(R.raw.dd_order_alarm)) {
            if (afd == null) return;
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            mp.setVolume(level, level);
            mp.setLooping(true);
            mp.setOnErrorListener((player, what, extra) -> {
                stop();
                return true;
            });
            mp.prepare();
            mp.start();
            mediaPlayer = mp;
        } catch (Exception ignored) {
            stop();
        }
    }

    private static short[] buildLoopPcm(String sound, boolean escalated) {
        if ("high-chime".equals(sound)) {
            double cycleSec = escalated ? 0.90 : 1.25;
            double[] buf = new double[(int) Math.round(SAMPLE_RATE * cycleSec)];
            if (escalated) {
                addTone(buf, 0.00, 0.22, 987.77, 0.65);
                addTone(buf, 0.14, 0.22, 1318.51, 0.65);
                addTone(buf, 0.28, 0.24, 1567.98, 0.70);
                addTone(buf, 0.44, 0.30, 1975.53, 0.75);
            } else {
                addTone(buf, 0.00, 0.30, 880.00, 0.60);
                addTone(buf, 0.18, 0.30, 1174.66, 0.60);
                addTone(buf, 0.36, 0.44, 1567.98, 0.70);
            }
            return quantize(buf);
        }

        if ("modulating-siren".equals(sound)) {
            double cycleSec = escalated ? 0.56 : 0.84;
            double[] buf = new double[(int) Math.round(SAMPLE_RATE * cycleSec)];
            double phase = 0.0;
            double minHz = escalated ? 580.0 : 480.0;
            double maxHz = escalated ? 1160.0 : 960.0;
            for (int i = 0; i < buf.length; i++) {
                double t = (double) i / buf.length;
                double tri = t < 0.5 ? (t * 2.0) : (2.0 - t * 2.0);
                double freq = minHz + (maxHz - minHz) * tri;
                phase += (2.0 * Math.PI * freq) / SAMPLE_RATE;
                double edgeEnv = 1.0;
                int fadeSamples = Math.min(buf.length / 10, (int) (0.012 * SAMPLE_RATE));
                if (i < fadeSamples) edgeEnv = (double) i / fadeSamples;
                else if (buf.length - 1 - i < fadeSamples) edgeEnv = (double) (buf.length - 1 - i) / fadeSamples;
                double wave = 0.70 * Math.sin(phase) + 0.22 * Math.sin(phase * 2.0);
                buf[i] = wave * 0.78 * edgeEnv;
            }
            return quantize(buf);
        }

        // "digital-beeps": urgent Glovo/Uber-Eats style triple/quadruple chime burst (~0.5s pause before repeat)
        double cycleSec = escalated ? 0.78 : 1.05;
        double[] buf = new double[(int) Math.round(SAMPLE_RATE * cycleSec)];
        if (escalated) {
            addTone(buf, 0.00, 0.10, 1174.66, 0.80);
            addTone(buf, 0.13, 0.10, 1174.66, 0.80);
            addTone(buf, 0.26, 0.10, 1479.98, 0.85);
            addTone(buf, 0.39, 0.16, 1760.00, 0.90);
        } else {
            addTone(buf, 0.00, 0.11, 987.77, 0.75);
            addTone(buf, 0.16, 0.11, 987.77, 0.75);
            addTone(buf, 0.32, 0.18, 1318.51, 0.85);
        }
        return quantize(buf);
    }

    private static void addTone(double[] buf, double startSec, double durSec, double freqHz, double amp) {
        int start = Math.max(0, (int) Math.round(startSec * SAMPLE_RATE));
        int count = Math.max(1, (int) Math.round(durSec * SAMPLE_RATE));
        int end = Math.min(buf.length, start + count);
        int attack = Math.max(1, (int) Math.round(0.008 * SAMPLE_RATE));
        int release = Math.max(1, (int) Math.round(0.025 * SAMPLE_RATE));

        for (int i = start; i < end; i++) {
            int idx = i - start;
            double env = 1.0;
            if (idx < attack) env = (double) idx / attack;
            else if (end - 1 - i < release) env = Math.max(0.0, (double) (end - 1 - i) / release);

            double t = (double) idx / SAMPLE_RATE;
            double sample = 0.72 * Math.sin(2.0 * Math.PI * freqHz * t)
                + 0.20 * Math.sin(2.0 * Math.PI * freqHz * 2.0 * t)
                + 0.08 * Math.sin(2.0 * Math.PI * freqHz * 3.0 * t);
            buf[i] += sample * amp * env;
        }
    }

    private static short[] quantize(double[] buf) {
        short[] out = new short[buf.length];
        for (int i = 0; i < buf.length; i++) {
            double clamped = Math.max(-0.98, Math.min(0.98, buf[i]));
            out[i] = (short) Math.round(clamped * Short.MAX_VALUE);
        }
        return out;
    }
}
