package com.datezone.app;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.datezone.app.api.ApiClient;
import com.datezone.app.api.ChatUi;
import com.google.android.material.imageview.ShapeableImageView;

import org.json.JSONArray;
import org.json.JSONObject;

public class IncomingCallActivity extends AppCompatActivity {

    public static final String EXTRA_NAME = "EXTRA_NAME";
    public static final String EXTRA_CALL_ID = "EXTRA_CALL_ID";
    public static final String EXTRA_MATCH_ID = "EXTRA_MATCH_ID";
    public static final String EXTRA_IS_VIDEO = "EXTRA_IS_VIDEO";
    public static final String EXTRA_PHOTO_URL = "EXTRA_PHOTO_URL";
    public static final String EXTRA_ICE_SERVERS = "EXTRA_ICE_SERVERS";

    private static IncomingCallActivity activeInstance;

    private String callerName = "Minh Anh";
    private long callId;
    private long matchId;
    private boolean isVideo;
    private String photoUrl = "";
    private String iceServersStr = "[]";

    private ApiClient api;

    public static void finishIfActive(long endingCallId) {
        if (activeInstance != null && !activeInstance.isFinishing()) {
            if (endingCallId <= 0 || endingCallId == activeInstance.callId) {
                activeInstance.finish();
            }
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;

        if (getSupportActionBar() != null) {
            getSupportActionBar().hide();
        }

        setContentView(R.layout.activity_incoming_call);

        View root = findViewById(R.id.incomingCallRoot);
        if (root != null) {
            int left = root.getPaddingLeft();
            int top = root.getPaddingTop();
            int right = root.getPaddingRight();
            int bottom = root.getPaddingBottom();

            ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
                Insets bars = insets.getInsets(
                        WindowInsetsCompat.Type.systemBars()
                                | WindowInsetsCompat.Type.ime()
                );

                view.setPadding(
                        left + bars.left,
                        top + bars.top,
                        right + bars.right,
                        bottom + bars.bottom
                );

                return insets;
            });
            ViewCompat.requestApplyInsets(root);
        }

        api = new ApiClient(this);

        Intent intent = getIntent();
        if (intent != null) {
            if (intent.hasExtra(EXTRA_NAME)) {
                String name = intent.getStringExtra(EXTRA_NAME);
                if (name != null && !name.trim().isEmpty()) callerName = name;
            }
            callId = intent.getLongExtra(EXTRA_CALL_ID, 0);
            matchId = intent.getLongExtra(EXTRA_MATCH_ID, 0);
            isVideo = intent.getBooleanExtra(EXTRA_IS_VIDEO, false);
            photoUrl = intent.getStringExtra(EXTRA_PHOTO_URL);
            if (photoUrl == null) photoUrl = "";
            String servers = intent.getStringExtra(EXTRA_ICE_SERVERS);
            if (servers != null && !servers.isEmpty()) iceServersStr = servers;
        }

        initViewsAndData();
        setupActionButtons();
    }

    @Override
    protected void onDestroy() {

        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
    }

    private void initViewsAndData() {
        TextView tvCallTypeTitle = findViewById(R.id.tvCallTypeTitle);
        TextView tvCallerName = findViewById(R.id.tvCallerName);
        ShapeableImageView ivCallerAvatar = findViewById(R.id.ivCallerAvatar);
        TextView tvCallerAvatarLetter = findViewById(R.id.tvCallerAvatarLetter);

        if (tvCallTypeTitle != null) {
            tvCallTypeTitle.setText(isVideo ? "Cuộc gọi video đến" : "Cuộc gọi thoại đến");
        }

        if (tvCallerName != null) {
            tvCallerName.setText(callerName);
        }

        ChatUi.bindAvatar(ivCallerAvatar, tvCallerAvatarLetter, photoUrl, callerName);
    }

    private void setupActionButtons() {
        ImageButton btnDeclineCall = findViewById(R.id.btnDeclineCall);
        ImageButton btnAnswerCall = findViewById(R.id.btnAnswerCall);

        if (btnDeclineCall != null) {
            btnDeclineCall.setOnClickListener(v -> declineCall());
        }

        if (btnAnswerCall != null) {
            btnAnswerCall.setOnClickListener(v -> acceptCall());
        }
    }

    private void declineCall() {
        if (callId > 0) {
            api.request(this, "POST", "calls/" + callId + "/reject", null, new ApiClient.Callback() {
                @Override public void onSuccess(JSONObject response) { }
                @Override public void onError(String message) { }
            });
        }
        finish();
    }

    private void acceptCall() {
        if (callId <= 0) {
            launchChatCallActivity();
            return;
        }

        api.request(this, "POST", "calls/" + callId + "/accept", null, new ApiClient.Callback() {
            @Override
            public void onSuccess(JSONObject response) throws Exception {
                JSONObject data = response.optJSONObject("data");
                JSONArray servers = data == null ? null : data.optJSONArray("iceServers");
                if (servers != null) iceServersStr = servers.toString();
                launchChatCallActivity();
            }

            @Override
            public void onError(String message) {
                Toast.makeText(IncomingCallActivity.this, message, Toast.LENGTH_LONG).show();
            }
        });
    }

    private void launchChatCallActivity() {
        Intent intent = new Intent(IncomingCallActivity.this, ChatCallActivity.class);
        intent.putExtra(ChatCallActivity.EXTRA_NAME, callerName);
        intent.putExtra(ChatCallActivity.EXTRA_IS_VIDEO_CALL, isVideo);
        intent.putExtra(ChatCallActivity.EXTRA_MATCH_ID, matchId);
        intent.putExtra(ChatCallActivity.EXTRA_CALL_ID, callId);
        intent.putExtra(ChatCallActivity.EXTRA_INCOMING, true);
        intent.putExtra(ChatCallActivity.EXTRA_ICE_SERVERS, iceServersStr);
        intent.putExtra(ChatCallActivity.EXTRA_PHOTO_URL, photoUrl);
        startActivity(intent);
        finish();
    }
}
