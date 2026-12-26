package pl.delhidelicious.admin.alarm;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.PowerManager;
import androidx.annotation.Nullable;
import pl.delhidelicious.admin.R;

/**
 * Plays continuous looping high-pitched chime audio without silence gaps.
 * Primary playback uses MediaPlayer with R.raw.dd_high_chime (44.1 kHz PCM WAV) and explicit AudioFocus;
 * fallback uses AudioTrack MODE_STREAM at 44.1 kHz so audio never fails silently on Samsung/Android HALs.
 */
public final class AlarmSoundPlayer {

    private static final int SAMPLE_RATE = 44100;
    public static final String ONLY_SOUND = "high-chime";

    private final Context context;
    @Nullable
    private AudioManager audioManager;
    @Nullable
    private AudioFocusRequest focusRequest;
    @Nullable
    private MediaPlayer mediaPlayer;
    @Nullable
    private AudioTrack streamTrack;
    @Nullable
    private Thread streamThread;
    private volatile boolean streaming = false;
    private String currentSignature = "";
    private float currentLevel = 0.95f;

    public AlarmSoundPlayer(Context context) {
        this.context = context.getApplicationContext();
        this.audioManager = (AudioManager) this.context.getSystemService(Context.AUDIO_SERVICE);
    }

    public static String normalizeSound(@Nullable String raw) {
        return ONLY_SOUND;
    }

    public synchronized boolean isPlaying() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) return true;
            } catch (Exception ignored) {}
        }
        return streaming && streamTrack != null;
    }

    public synchronized void startContinuous(@Nullable String rawSound, int volumePct, boolean escalated) {
        float level = Math.max(0.15f, Math.min(1.0f, (escalated ? 100 : volumePct) / 100f));
        String signature = ONLY_SOUND + "|" + escalated;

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

        int usage = resolvePreferredAudioUsage();
        requestAlarmFocus(usage);

        if (startMediaPlayerLoop(level, usage, escalated)) {
            return;
        }

        if (!startPcmStreamFallback(escalated, level, usage)) {
            currentSignature = "";
            abandonAlarmFocus();
        }
    }

    public synchronized void stop() {
        currentSignature = "";
        streaming = false;
        if (streamThread != null) {
            streamThread.interrupt();
            streamThread = null;
        }
        if (streamTrack != null) {
            try {
                streamTrack.pause();
            } catch (Exception ignored) {}
            try {
                streamTrack.flush();
            } catch (Exception ignored) {}
            try {
                streamTrack.stop();
            } catch (Exception ignored) {}
            try {
                streamTrack.release();
            } catch (Exception ignored) {}
            streamTrack = null;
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
        abandonAlarmFocus();
    }

    private int resolvePreferredAudioUsage() {
        if (audioManager == null) return AudioAttributes.USAGE_ALARM;
        try {
            int alarmVol = audioManager.getStreamVolume(AudioManager.STREAM_ALARM);
            int musicVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
            if (alarmVol <= 0 && musicVol > 0) {
                return AudioAttributes.USAGE_MEDIA;
            }
        } catch (Exception ignored) {}
        return AudioAttributes.USAGE_ALARM;
    }

    private void requestAlarmFocus(int usage) {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(usage)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                AudioFocusRequest req = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .build();
                focusRequest = req;
                audioManager.requestAudioFocus(req);
            } else {
                int streamType = usage == AudioAttributes.USAGE_MEDIA
                    ? AudioManager.STREAM_MUSIC
                    : AudioManager.STREAM_ALARM;
                audioManager.requestAudioFocus(null, streamType, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            }
        } catch (Exception ignored) {}
    }

    private void abandonAlarmFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (focusRequest != null) {
                    audioManager.abandonAudioFocusRequest(focusRequest);
                    focusRequest = null;
                }
            } else {
                audioManager.abandonAudioFocus(null);
            }
        } catch (Exception ignored) {}
    }

    private void applyVolume(float level) {
        if (mediaPlayer != null) {
            try {
                mediaPlayer.setVolume(level, level);
            } catch (Exception ignored) {}
        }
        if (streamTrack != null) {
            try {
                streamTrack.setVolume(level);
            } catch (Exception ignored) {}
        }
    }

    private boolean startMediaPlayerLoop(float level, int usage, boolean escalated) {
        try (AssetFileDescriptor afd = context.getResources().openRawResourceFd(R.raw.dd_high_chime)) {
            if (afd == null) return false;
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(usage)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            mp.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK);
            mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            mp.setVolume(level, level);
            mp.setLooping(true);
            mp.setOnErrorListener((player, what, extra) -> {
                synchronized (AlarmSoundPlayer.this) {
                    stop();
                    startPcmStreamFallback(escalated, level, resolvePreferredAudioUsage());
                }
                return true;
            });
            mp.prepare();
            mp.start();
            mediaPlayer = mp;
            return true;
        } catch (Exception ignored) {
            if (mediaPlayer != null) {
                try {
                    mediaPlayer.release();
                } catch (Exception e2) {}
                mediaPlayer = null;
            }
            return false;
        }
    }

    private boolean startPcmStreamFallback(boolean escalated, float level, int usage) {
        try {
            short[] pcm = buildHighChimePcm(escalated);
            if (pcm.length == 0) return false;

            int minBufBytes = AudioTrack.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            int bufBytes = Math.max(minBufBytes > 0 ? minBufBytes * 2 : 16384, 16384);

            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(usage)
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
                .setBufferSizeInBytes(bufBytes)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build();

            if (track.getState() != AudioTrack.STATE_INITIALIZED) {
                track.release();
                return false;
            }

            track.setVolume(level);
            track.play();
            streamTrack = track;
            streaming = true;

            Thread t = new Thread(() -> {
                final short[] localPcm = pcm;
                while (streaming && !Thread.currentThread().isInterrupted()) {
                    try {
                        int offset = 0;
                        while (streaming && offset < localPcm.length) {
                            int chunk = Math.min(4096, localPcm.length - offset);
                            int written = track.write(localPcm, offset, chunk);
                            if (written <= 0) {
                                streaming = false;
                                break;
                            }
                            offset += written;
                        }
                    } catch (Exception ignored) {
                        streaming = false;
                        break;
                    }
                }
            }, "dd-alarm-pcm-stream");
            t.setDaemon(true);
            t.start();
            streamThread = t;
            return true;
        } catch (Exception ignored) {
            streaming = false;
            return false;
        }
    }

    private static short[] buildHighChimePcm(boolean escalated) {
        double cycleSec = escalated ? 0.95 : 1.30;
        double[] buf = new double[(int) Math.round(SAMPLE_RATE * cycleSec)];
        if (escalated) {
            addBellStrike(buf, 0.00, 987.77, 0.85, 0.45);
            addBellStrike(buf, 0.13, 1318.51, 0.85, 0.45);
            addBellStrike(buf, 0.26, 1760.00, 0.95, 0.60);
        } else {
            addBellStrike(buf, 0.00, 987.77, 0.80, 0.50);
            addBellStrike(buf, 0.14, 1318.51, 0.80, 0.50);
            addBellStrike(buf, 0.28, 1760.00, 0.92, 0.75);
        }
        return quantize(buf);
    }

    private static void addBellStrike(double[] buf, double startSec, double rootHz, double amp, double decaySec) {
        int start = Math.max(0, (int) Math.round(startSec * SAMPLE_RATE));
        int attack = Math.max(1, (int) Math.round(0.004 * SAMPLE_RATE));
        double[] mults = {1.0, 2.0, 3.0, 4.18};
        double[] gains = {0.72, 0.42, 0.28, 0.14};
        double[] decays = {decaySec, decaySec * 0.78, decaySec * 0.55, decaySec * 0.35};

        for (int i = start; i < buf.length; i++) {
            int idx = i - start;
            double t = (double) idx / SAMPLE_RATE;
            double env = idx < attack ? ((double) idx / attack) : 1.0;
            double s = 0.0;
            for (int m = 0; m < mults.length; m++) {
                if (t <= decays[m] * 3.0) {
                    s += Math.sin(2.0 * Math.PI * rootHz * mults[m] * t)
                        * gains[m]
                        * Math.exp(-t / (decays[m] * 0.38));
                }
            }
            buf[i] += s * amp * env;
        }
    }

    private static short[] quantize(double[] buf) {
        double peak = 0.0;
        for (double v : buf) {
            peak = Math.max(peak, Math.abs(v));
        }
        double norm = peak > 0.0 ? (0.94 / peak) : 1.0;
        short[] out = new short[buf.length];
        for (int i = 0; i < buf.length; i++) {
            double clamped = Math.max(-0.98, Math.min(0.98, buf[i] * norm));
            out[i] = (short) Math.round(clamped * Short.MAX_VALUE);
        }
        return out;
    }
}
