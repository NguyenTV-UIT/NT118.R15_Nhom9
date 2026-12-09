package com.datezone.app;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.PopupWindow;
import android.widget.TextView;

import com.datezone.app.api.ChatUi;
import com.google.android.material.imageview.ShapeableImageView;

import org.json.JSONObject;

public class InAppNotificationManager {

    private static PopupWindow activeWindow;

    public static void show(Activity activity, String senderName, String avatarUrl, String messageText, long matchId, JSONObject partnerJson) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;

        // Nếu đang mở đúng trang chat của đối phương đó thì không hiện Popup thông báo đè lên nữa
        if (activity instanceof ChatDetailActivity) {
            return;
        }

        Handler mainHandler = new Handler(Looper.getMainLooper());
        mainHandler.post(() -> {
            try {
                if (activeWindow != null && activeWindow.isShowing()) {
                    activeWindow.dismiss();
                    activeWindow = null;
                }

                View view = LayoutInflater.from(activity).inflate(R.layout.in_app_message_notification, null);

                ShapeableImageView ivAvatar = view.findViewById(R.id.ivNotifAvatar);
                TextView tvAvatarLetter = view.findViewById(R.id.tvNotifAvatarLetter);
                TextView tvSenderName = view.findViewById(R.id.tvNotifSenderName);
                TextView tvMessagePreview = view.findViewById(R.id.tvNotifMessagePreview);
                TextView tvNotifTime = view.findViewById(R.id.tvNotifTime);
                View cardNotif = view.findViewById(R.id.cardInAppNotification);

                String name = (senderName != null && !senderName.trim().isEmpty()) ? senderName : "Người tương hợp";
                if (tvSenderName != null) tvSenderName.setText(name);
                if (tvMessagePreview != null) tvMessagePreview.setText(messageText != null ? messageText : "Đã gửi một tin nhắn");
                if (tvNotifTime != null) tvNotifTime.setText("Bây giờ");

                ChatUi.bindAvatar(ivAvatar, tvAvatarLetter, avatarUrl, name);

                PopupWindow popupWindow = new PopupWindow(
                        view,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        true
                );

                popupWindow.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
                popupWindow.setOutsideTouchable(true);
                popupWindow.setFocusable(false);

                if (cardNotif != null) {
                    cardNotif.setOnClickListener(v -> {
                        popupWindow.dismiss();
                        if (partnerJson != null) {
                            activity.startActivity(ChatUi.chatIntent(activity, matchId, partnerJson));
                        }
                    });
                }

                activeWindow = popupWindow;
                popupWindow.showAtLocation(activity.getWindow().getDecorView(), Gravity.TOP | Gravity.CENTER_HORIZONTAL, 0, 40);

                mainHandler.postDelayed(() -> {
                    if (popupWindow.isShowing()) {
                        try {
                            popupWindow.dismiss();
                        } catch (Exception ignored) { }
                    }
                }, 4500);

            } catch (Exception ignored) { }
        });
    }

    /** Hiển thị thông báo "Lượt thích mới" (Có 1 người mới thích bạn -> Bấm vào mở ProfileObject2Activity) */
    public static void showLikeNotification(Activity activity, String likerName, String age, String details, String location, String avatarUrl, JSONObject remoteProfileJson) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;

        Handler mainHandler = new Handler(Looper.getMainLooper());
        mainHandler.post(() -> {
            try {
                if (activeWindow != null && activeWindow.isShowing()) {
                    activeWindow.dismiss();
                    activeWindow = null;
                }

                View view = LayoutInflater.from(activity).inflate(R.layout.in_app_like_notification, null);

                ShapeableImageView ivAvatar = view.findViewById(R.id.ivLikeNotifAvatar);
                TextView tvAvatarLetter = view.findViewById(R.id.tvLikeNotifAvatarLetter);
                TextView tvSubtitle = view.findViewById(R.id.tvLikeNotifSubtitle);
                TextView tvTime = view.findViewById(R.id.tvLikeNotifTime);
                View cardNotif = view.findViewById(R.id.cardInAppLikeNotification);

                String name = (likerName != null && !likerName.trim().isEmpty()) ? likerName : "Minh Anh";
                if (tvSubtitle != null) {
                    tvSubtitle.setText(name + " vừa thích bạn. Hãy xem hồ sơ của bạn ấy nhé.");
                }
                if (tvTime != null) tvTime.setText("Bây giờ");

                ChatUi.bindAvatar(ivAvatar, tvAvatarLetter, avatarUrl, name);

                PopupWindow popupWindow = new PopupWindow(
                        view,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        true
                );

                popupWindow.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
                popupWindow.setOutsideTouchable(true);
                popupWindow.setFocusable(false);

                if (cardNotif != null) {
                    cardNotif.setOnClickListener(v -> {
                        popupWindow.dismiss();
                        android.content.Intent intent = new android.content.Intent(activity, ProfileObject2Activity.class);
                        intent.putExtra(ProfileObject2Activity.EXTRA_NAME, name);
                        intent.putExtra(ProfileObject2Activity.EXTRA_AGE, age != null ? age : "25 tuổi");
                        intent.putExtra(ProfileObject2Activity.EXTRA_DETAILS, details != null ? details : "Chiều cao 165 cm  Cân nặng 55 kg  Giới tính Nữ");
                        intent.putExtra(ProfileObject2Activity.EXTRA_LOCATION, location != null ? location : "Cách bạn 2,5 km");
                        if (remoteProfileJson != null) {
                            intent.putExtra(ProfileObject2Activity.EXTRA_REMOTE_PROFILE, remoteProfileJson.toString());
                        }
                        activity.startActivity(intent);
                    });
                }

                activeWindow = popupWindow;
                popupWindow.showAtLocation(activity.getWindow().getDecorView(), Gravity.TOP | Gravity.CENTER_HORIZONTAL, 0, 40);

                mainHandler.postDelayed(() -> {
                    if (popupWindow.isShowing()) {
                        try {
                            popupWindow.dismiss();
                        } catch (Exception ignored) { }
                    }
                }, 4500);

            } catch (Exception ignored) { }
        });
    }
}
