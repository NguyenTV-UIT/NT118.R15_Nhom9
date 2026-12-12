package com.datezone.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.datezone.app.api.ChatUi;
import com.datezone.app.api.Push;
import com.datezone.app.api.SessionStore;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Map;

/**
 * Nhận thông báo đẩy từ server (qua Firebase) khi app ở nền / đã tắt và hiện lên thanh thông báo.
 *
 * Server luôn gửi dạng data: { kind, title, body, ...dữ liệu riêng } (xem backend/src/services/fcm.js).
 *   kind = new_message  -> bấm vào mở đúng cuộc trò chuyện
 *          new_match    -> mở cuộc trò chuyện với người vừa tương hợp
 *          new_like / super_like -> mở tab Lượt thích
 *          incoming_call / missed_call -> mở cuộc trò chuyện (đang đổ chuông thì app tự hiện màn nghe máy)
 *          session.revoked (im lặng) -> máy bị đăng xuất từ xa: xoá phiên, không hiện thông báo
 */
public class PushService extends FirebaseMessagingService {
    public static final String CHANNEL_MESSAGES = "datezone_messages";
    public static final String CHANNEL_MATCHES = "datezone_matches";
    public static final String CHANNEL_CALLS = "datezone_calls";

    @Override
    public void onNewToken(@NonNull String token) {
        Push.onNewToken(this, token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        String kind = value(data, "kind");

        if ("session.revoked".equals(kind)) {
            handleRevoked(data);
            return;
        }
        if ("1".equals(value(data, "silent"))) return;
        if (new SessionStore(this).accessToken().isEmpty()) return; // đã đăng xuất: không hiện thông báo của tài khoản cũ
        // Đang mở app thì đã có popup trong app (WebSocket), không hiện thêm ở thanh thông báo
        if (DateZoneApp.isInForeground()) return;

        show(kind, data);
    }

    /** Thiết bị này bị đăng xuất từ thiết bị khác: xoá phiên nếu đúng là phiên đang dùng. */
    private void handleRevoked(Map<String, String> data) {
        if ("logout".equals(value(data, "reason"))) return; // chính máy này vừa bấm đăng xuất
        long sessionId = parseLong(value(data, "sessionId"));
        if (sessionId > 0 && sessionId == Push.currentSessionId(this)) {
            new SessionStore(this).clear();
            showSimple(CHANNEL_MATCHES, 1, value(data, "title"), value(data, "body"), launcher());
        }
    }

    private void show(String kind, Map<String, String> data) {
        String title = value(data, "title");
        String body = value(data, "body");
        long matchId = parseLong(value(data, "matchId"));
        switch (kind) {
            case "new_message": {
                String name = value(data, "senderName");
                Intent chat = chatIntent(matchId, parseLong(value(data, "senderId")), name.isEmpty() ? title : name);
                showSimple(CHANNEL_MESSAGES, notificationId("msg", matchId), title, body, withHome(chat));
                break;
            }
            case "new_match": {
                Intent chat = chatIntent(matchId, parseLong(value(data, "userId")), value(data, "name"));
                showSimple(CHANNEL_MATCHES, notificationId("match", matchId), title, body, withHome(chat));
                break;
            }
            case "new_like":
            case "super_like":
                showSimple(CHANNEL_MATCHES, 2, title, body, withHome(new Intent(this, MatchesActivity.class)));
                break;
            case "incoming_call":
            case "missed_call": {
                String name = value(data, "name");
                Intent chat = chatIntent(matchId, parseLong(value(data, "fromUserId")), name.isEmpty() ? title : name);
                showSimple(CHANNEL_CALLS, notificationId("call", matchId), title, body, withHome(chat));
                break;
            }
            default:
                if (!title.isEmpty() || !body.isEmpty()) showSimple(CHANNEL_MATCHES, 3, title, body, launcher());
        }
    }

    private Intent chatIntent(long matchId, long partnerId, String name) {
        if (matchId <= 0) return new Intent(this, HomeActivity.class);
        JSONObject partner = new JSONObject();
        try {
            if (partnerId > 0) partner.put("id", partnerId);
            partner.put("displayName", name);
        } catch (JSONException ignored) { }
        return ChatUi.chatIntent(this, matchId, partner);
    }

    /** Bấm thông báo: mở màn đích, bấm Back thì về màn Trang chủ thay vì thoát app. */
    private PendingIntent[] withHome(Intent target) {
        Intent home = new Intent(this, HomeActivity.class);
        home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return new PendingIntent[]{PendingIntent.getActivities(this, target.hashCode() ^ (int) System.nanoTime(),
                new Intent[]{home, target}, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)};
    }

    private PendingIntent[] launcher() {
        Intent intent = new Intent(this, LoginActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return new PendingIntent[]{PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)};
    }

    private void showSimple(String channel, int id, String title, String body, PendingIntent[] tap) {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        createChannels(this);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channel)
                .setSmallIcon(R.drawable.ic_settings_device)
                .setContentTitle(title.isEmpty() ? getString(R.string.app_name) : title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(CHANNEL_CALLS.equals(channel) ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(tap[0]);
        try {
            NotificationManagerCompat.from(this).notify(id, builder.build());
        } catch (SecurityException ignored) { } // người dùng tắt quyền thông báo
    }

    /** Tạo các kênh thông báo (Android 8+). Gọi nhiều lần không sao. */
    public static void createChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_MESSAGES, "Tin nhắn", NotificationManager.IMPORTANCE_HIGH));
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_MATCHES, "Lượt thích và tương hợp", NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_CALLS, "Cuộc gọi", NotificationManager.IMPORTANCE_HIGH));
    }

    /** Mỗi cuộc trò chuyện 1 thông báo (tin mới thay tin cũ), khác nhau theo loại. */
    private static int notificationId(String prefix, long matchId) {
        return (prefix + ":" + matchId).hashCode();
    }

    private static String value(Map<String, String> data, String key) {
        String v = data.get(key);
        return v == null ? "" : v;
    }

    private static long parseLong(String s) {
        try { return Long.parseLong(s); } catch (NumberFormatException e) { return -1; }
    }
}
