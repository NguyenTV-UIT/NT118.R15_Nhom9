package com.datezone.app.api;

import android.app.Activity;
import android.content.Intent;
import android.widget.Toast;
import androidx.appcompat.app.AlertDialog;
import com.datezone.app.ActiveCallManager;
import com.datezone.app.ChatCallActivity;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Cuộc gọi đến: hỏi Nghe / Từ chối ở bất kỳ màn hình nào đang mở.
 * Nguồn: sự kiện call.incoming qua WebSocket (DateZoneApp), hoặc check() hỏi GET /calls/active khi vừa nối lại.
 */
public final class IncomingCalls {
    private static long promptedCallId;
    private static AlertDialog dialog;

    private IncomingCalls() { }

    /** Hỏi máy chủ xem có ai đang gọi mình không (dùng khi vừa mở app / vừa nối lại WebSocket). */
    public static void check(Activity owner) {
        if (owner.isFinishing() || owner.isDestroyed() || ActiveCallManager.getInstance().isCallActive()) return;
        if (new SessionStore(owner).accessToken().isEmpty()) return;
        new ApiClient(owner).request(owner, "GET", "calls/active", null, new ApiClient.Callback() {
            @Override public void onSuccess(JSONObject response) {
                JSONObject data = response.optJSONObject("data");
                if (data == null) return;
                onIncoming(owner, data.optJSONObject("call"), data.optJSONObject("partner"), data.optJSONArray("iceServers"));
            }
            @Override public void onError(String message) { }
        });
    }

    /** Có cuộc gọi đang đổ chuông tới mình -> hiện hộp thoại (mỗi cuộc gọi chỉ hỏi 1 lần). */
    public static void onIncoming(Activity owner, JSONObject call, JSONObject partner, JSONArray iceServers) {
        if (call == null || owner.isFinishing() || owner.isDestroyed()) return;
        if (!"ringing".equals(call.optString("status")) || call.optBoolean("isCaller")) return;
        long callId = call.optLong("id");
        if (callId <= 0 || callId == promptedCallId) return;
        promptedCallId = callId;
        ApiClient api = new ApiClient(owner);
        if (ActiveCallManager.getInstance().isCallActive()) { // đang trong cuộc gọi khác -> báo bận
            api.request(owner, "POST", "calls/" + callId + "/reject", null, silent());
            return;
        }
        boolean video = "video".equals(call.optString("type"));
        String name = ChatUi.text(partner, "displayName");
        String caller = name.isEmpty() ? "Người tương hợp" : name;

        Intent intent = new Intent(owner, com.datezone.app.IncomingCallActivity.class);
        intent.putExtra(com.datezone.app.IncomingCallActivity.EXTRA_NAME, caller);
        intent.putExtra(com.datezone.app.IncomingCallActivity.EXTRA_CALL_ID, callId);
        intent.putExtra(com.datezone.app.IncomingCallActivity.EXTRA_MATCH_ID, call.optLong("matchId"));
        intent.putExtra(com.datezone.app.IncomingCallActivity.EXTRA_IS_VIDEO, video);
        intent.putExtra(com.datezone.app.IncomingCallActivity.EXTRA_PHOTO_URL, ChatUi.text(partner, "avatarUrl"));
        intent.putExtra(com.datezone.app.IncomingCallActivity.EXTRA_ICE_SERVERS, iceServers == null ? "[]" : iceServers.toString());
        owner.startActivity(intent);
    }

    /** Người gọi đã cúp / hết chuông trước khi mình trả lời -> đóng màn hình cuộc gọi đến. */
    public static void onCallOver(long callId) {
        if (callId == promptedCallId) dismiss();
        com.datezone.app.IncomingCallActivity.finishIfActive(callId);
    }

    private static void dismiss() {
        AlertDialog current = dialog;
        dialog = null;
        try { if (current != null && current.isShowing()) current.dismiss(); }
        catch (RuntimeException ignored) { /* màn hình chứa hộp thoại đã đóng */ }
    }

    private static ApiClient.Callback silent() {
        return new ApiClient.Callback() {
            @Override public void onSuccess(JSONObject response) { }
            @Override public void onError(String message) { }
        };
    }
}
