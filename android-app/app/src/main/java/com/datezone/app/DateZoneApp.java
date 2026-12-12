package com.datezone.app;

import android.app.Activity;
import android.app.Application;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import com.datezone.app.api.ChatUi;
import com.datezone.app.api.IncomingCalls;
import com.datezone.app.api.Realtime;

import org.json.JSONObject;

public class DateZoneApp extends Application {
    private static final long BACKGROUND_GRACE_MS = 5000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private int startedActivities;
    private Activity currentActivity;
    private static DateZoneApp instance;

    /** Có màn hình nào của app đang hiện không (PushService dùng để không hiện trùng thông báo). */
    public static boolean isInForeground() {
        return instance != null && instance.startedActivities > 0;
    }

    /** App xuống nền quá vài giây thì ngắt realtime (trừ khi đang trong cuộc gọi). */
    private final Runnable stopRealtime = () -> {
        if (startedActivities == 0 && !ActiveCallManager.getInstance().isCallActive()) Realtime.get().stop();
    };

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        // Thông báo khi app ở nền / đã tắt (Firebase). Chưa có google-services.json thì bỏ qua.
        PushService.createChannels(this);
        com.datezone.app.api.Push.syncToken(this);
        Realtime.get().addListener(this::onRealtimeEvent);
        registerActivityLifecycleCallbacks(new ActivityLifecycleCallbacks() {
            @Override
            public void onActivityCreated(Activity activity, Bundle savedInstanceState) {}

            @Override
            public void onActivityStarted(Activity activity) {
                startedActivities++;
                handler.removeCallbacks(stopRealtime);
                Realtime.get().start(DateZoneApp.this);
            }

            @Override
            public void onActivityResumed(Activity activity) {
                currentActivity = activity;
                OngoingCallBarHelper.updateOngoingCallBar(activity);
            }

            @Override
            public void onActivityPaused(Activity activity) {
                if (currentActivity == activity) currentActivity = null;
            }

            @Override
            public void onActivityStopped(Activity activity) {
                startedActivities = Math.max(0, startedActivities - 1);
                if (startedActivities == 0) handler.postDelayed(stopRealtime, BACKGROUND_GRACE_MS);
            }

            @Override
            public void onActivitySaveInstanceState(Activity activity, Bundle outState) {}

            @Override
            public void onActivityDestroyed(Activity activity) {}
        });
    }

    /** Sự kiện cần xử lý ở MỌI màn hình: cuộc gọi đến, tương hợp mới. */
    private void onRealtimeEvent(String event, JSONObject data) {
        Activity activity = currentActivity;
        if ("call.incoming".equals(event)) {
            if (activity != null) IncomingCalls.onIncoming(activity, data.optJSONObject("call"), data.optJSONObject("from"), data.optJSONArray("iceServers"));
        } else if ("call.cancelled".equals(event) || "call.missed".equals(event) || "call.ended".equals(event)) {
            JSONObject call = data.optJSONObject("call");
            if (call != null) IncomingCalls.onCallOver(call.optLong("id"));
        } else if (Realtime.EVENT_OPEN.equals(event)) {
            // Vừa nối (lại): hỏi xem có cuộc gọi nào đang đổ chuông từ trước khi nối không
            if (activity != null) IncomingCalls.check(activity);
        } else if ("match.new".equals(event)) {
            String name = ChatUi.text(data.optJSONObject("user"), "displayName");
            if (activity != null && !name.isEmpty()) {
                Toast.makeText(activity, "🎉 Bạn và " + name + " đã tương hợp!", Toast.LENGTH_LONG).show();
            }
        } else if ("like.new".equals(event) || "match.like".equals(event) || "user.like".equals(event)) {
            // Server gửi { userId, superlike, user: hồ sơ công khai của người thích mình }
            if (activity != null && data != null) {
                JSONObject user = data.optJSONObject("user");
                if (user != null) {
                    String likerName = ChatUi.text(user, "displayName");
                    String avatarUrl = ChatUi.text(user, "avatarUrl");
                    String age = user.isNull("age") ? "" : user.optInt("age") + " tuổi";
                    // Chỉ dùng dữ liệu thật; cân nặng luôn ẩn với người khác
                    String details = user.isNull("heightCm") ? "" : "Chiều cao " + user.optInt("heightCm") + " cm";
                    String location = user.isNull("distanceKm") ? "" : "Cách bạn " + user.optInt("distanceKm") + " km";
                    InAppNotificationManager.showLikeNotification(activity, likerName, age, details, location, avatarUrl, user);
                } else {
                    Toast.makeText(activity, data.optBoolean("superlike") ? "Có người vừa siêu thích bạn ⭐" : "Có người vừa thích bạn ❤️", Toast.LENGTH_SHORT).show();
                }
            }
        } else if ("session.revoked".equals(event) || "SESSION_REVOKED".equals(event) || "auth.session_revoked".equals(event)) {
            String msg = "Phiên đăng nhập của bạn đã bị hủy từ thiết bị khác.";
            if (data != null) {
                if (data.has("message")) msg = ChatUi.text(data, "message");
                else if (data.has("reason")) msg = ChatUi.text(data, "reason");
            }
            com.datezone.app.api.AuthFlow.handleSessionRevoked(this, msg);
        } else if ("message.new".equals(event) || "chat.message".equals(event)) {
            // Server gửi { message: {matchId, content, preview, fromMe, ...}, intimacy, unlocked, user: người gửi }
            if (activity != null && data != null) {
                JSONObject msg = data.optJSONObject("message");
                if (msg != null && !msg.optBoolean("fromMe") && !"call".equals(msg.optString("type"))) {
                    JSONObject user = data.optJSONObject("user");
                    long matchId = msg.optLong("matchId", data.optLong("matchId"));
                    // Đang mở đúng cuộc trò chuyện này thì không hiện popup
                    if (activity instanceof ChatDetailActivity
                            && activity.getIntent().getLongExtra(ChatDetailActivity.EXTRA_MATCH_ID, -1) == matchId) return;
                    String senderName = user == null ? "" : ChatUi.text(user, "displayName");
                    String avatarUrl = user == null ? "" : ChatUi.text(user, "avatarUrl");
                    String text = ChatUi.text(msg, "preview");
                    if (text.isEmpty()) text = ChatUi.text(msg, "content");
                    InAppNotificationManager.show(activity, senderName, avatarUrl, text, matchId, user);
                }
            }
        }
    }
}
