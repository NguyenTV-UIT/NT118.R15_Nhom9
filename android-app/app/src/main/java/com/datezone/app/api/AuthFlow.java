package com.datezone.app.api;

import android.app.Activity;
import android.content.Intent;
import com.datezone.app.*;
import org.json.JSONArray;
import org.json.JSONObject;

public final class AuthFlow {
    public static Class<?> destination(JSONObject user) {
        JSONObject onboarding = user.optJSONObject("onboarding");
        if (onboarding != null && onboarding.optBoolean("completed")) return HomeActivity.class;
        JSONArray missing = onboarding == null ? null : onboarding.optJSONArray("missing");
        if (missing == null) return EnterNameActivity.class;
        String[] fields = {"displayName", "photos", "birthday", "gender", "interests"};
        Class<?>[] pages = {EnterNameActivity.class, AddPhotosActivity.class, BirthdayActivity.class,
                GenderActivity.class, InterestsActivity.class};
        for (int i = 0; i < fields.length; i++) for (int j = 0; j < missing.length(); j++)
            if (fields[i].equals(missing.optString(j))) return pages[i];
        return ProfileReadyActivity.class;
    }

    public static void signedIn(Activity owner, JSONObject response) throws Exception {
        JSONObject data = response.getJSONObject("data");
        JSONObject user = data.getJSONObject("user");
        SessionStore session = new SessionStore(owner);
        session.clear();
        session.saveTokens(data.getJSONObject("tokens"));
        session.saveUser(user);
        Intent next = new Intent(owner, destination(user));
        next.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        owner.startActivity(next);
        owner.finish();
    }

    /**
     * Phiên đăng nhập bị hủy (từ thiết bị khác hoặc token hết hạn):
     * Xóa session, dừng kết nối Realtime, và chuyển về màn hình đăng nhập (LoginActivity)
     * với cờ FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_CLEAR_TASK để xóa toàn bộ BackStack.
     */
    public static void handleSessionRevoked(android.content.Context context, String message) {
        if (context == null) return;
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            try {
                SessionStore session = new SessionStore(context);
                session.clear();
                Realtime.get().stop();

                Intent intent = new Intent(context, LoginActivity.class);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
                if (message != null && !message.trim().isEmpty()) {
                    intent.putExtra("EXTRA_LOGOUT_REASON", message);
                }
                context.startActivity(intent);

                String msg = (message != null && !message.trim().isEmpty())
                        ? message
                        : "Phiên đăng nhập của bạn đã bị hủy hoặc hết hạn. Vui lòng đăng nhập lại.";
                android.widget.Toast.makeText(context.getApplicationContext(), msg, android.widget.Toast.LENGTH_LONG).show();
            } catch (Exception ignored) { }
        });
    }
}
