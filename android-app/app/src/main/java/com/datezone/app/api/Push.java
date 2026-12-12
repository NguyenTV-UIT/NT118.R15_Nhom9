package com.datezone.app.api;

import android.content.Context;
import android.util.Base64;
import android.util.Log;

import com.datezone.app.BuildConfig;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Thông báo đẩy qua Firebase Cloud Messaging (khi app ở nền / đã tắt).
 *
 * Firebase được khởi tạo bằng tay từ BuildConfig (đọc từ app/google-services.json lúc build, xem app/build.gradle.kts).
 * Máy build không có file đó -> các hàm ở đây không làm gì, app vẫn chạy bình thường (chỉ không có thông báo ngoài app).
 *
 * Luồng: đăng nhập / mở app -> lấy FCM token -> POST /users/me/device-token (server gắn token với phiên đăng nhập).
 * Đăng xuất -> server tự xoá token của phiên đó.
 */
public final class Push {
    private static final String TAG = "Push";
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();

    private Push() { }

    /** Có cấu hình Firebase lúc build không. */
    public static boolean configured() {
        return !BuildConfig.FIREBASE_APP_ID.isEmpty() && !BuildConfig.FIREBASE_SENDER_ID.isEmpty();
    }

    /** Khởi tạo Firebase (gọi ở Application.onCreate, trước khi nhận thông báo). Trả về false nếu chưa cấu hình. */
    public static boolean init(Context context) {
        if (!configured()) return false;
        try {
            if (FirebaseApp.getApps(context).isEmpty()) {
                FirebaseOptions options = new FirebaseOptions.Builder()
                        .setApplicationId(BuildConfig.FIREBASE_APP_ID)
                        .setApiKey(BuildConfig.FIREBASE_API_KEY)
                        .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
                        .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
                        .build();
                FirebaseApp.initializeApp(context.getApplicationContext(), options);
            }
            return true;
        } catch (RuntimeException e) {
            Log.w(TAG, "Không khởi tạo được Firebase", e);
            return false;
        }
    }

    /** Đã đăng nhập: lấy FCM token và gửi lên server (gọi sau khi đăng nhập và mỗi lần mở app). */
    public static void syncToken(Context context) {
        Context app = context.getApplicationContext();
        if (!init(app) || new SessionStore(app).accessToken().isEmpty()) return;
        try {
            FirebaseMessaging.getInstance().getToken()
                    .addOnSuccessListener(token -> register(app, token))
                    .addOnFailureListener(e -> Log.w(TAG, "Không lấy được FCM token (máy không có Google Play?)", e));
        } catch (RuntimeException e) {
            Log.w(TAG, "FirebaseMessaging lỗi", e);
        }
    }

    /** Gửi token lên server (chạy nền, lỗi thì bỏ qua: lần mở app sau sẽ thử lại). */
    static void register(Context context, String token) {
        if (token == null || token.isEmpty()) return;
        Context app = context.getApplicationContext();
        IO.execute(() -> {
            if (new SessionStore(app).accessToken().isEmpty()) return;
            // Cùng token + cùng phiên đăng nhập đã gửi rồi thì thôi (app mở lại / thức dậy nhận thông báo)
            android.content.SharedPreferences prefs = app.getSharedPreferences("datezone_push", Context.MODE_PRIVATE);
            String key = token + "@" + currentSessionId(app);
            if (key.equals(prefs.getString("registered", ""))) return;
            try {
                new ApiClient(app).execute("POST", "users/me/device-token",
                        new JSONObject().put("token", token).put("platform", "android"));
                prefs.edit().putString("registered", key).apply();
            } catch (Exception e) {
                Log.w(TAG, "Không đăng ký được token với server: " + e.getMessage());
            }
        });
    }

    /** Gọi khi FCM cấp token mới (PushService.onNewToken). */
    public static void onNewToken(Context context, String token) {
        register(context, token);
    }

    /** sid (mã phiên đăng nhập) trong access token hiện tại; -1 nếu không đọc được. */
    public static long currentSessionId(Context context) {
        String token = new SessionStore(context).accessToken();
        String[] parts = token.split("\\.");
        if (parts.length < 2) return -1;
        try {
            byte[] payload = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            return new JSONObject(new String(payload, StandardCharsets.UTF_8)).optLong("sid", -1);
        } catch (Exception e) {
            return -1;
        }
    }
}
