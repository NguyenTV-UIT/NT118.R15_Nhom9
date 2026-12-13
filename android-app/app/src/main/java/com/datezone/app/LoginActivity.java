package com.datezone.app;

import android.content.Intent;
import android.os.Bundle;
import android.util.Patterns;
import android.view.View;
import android.widget.EditText;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

public class LoginActivity extends AppCompatActivity {

    private EditText edtEmail;
    private EditText edtPassword;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Giữ đăng nhập: đã có phiên trên máy thì không hiện form, chuyển thẳng vào app.
        // Vừa bị đăng xuất (có EXTRA_LOGOUT_REASON) thì luôn hiện form.
        if (savedInstanceState == null && !getIntent().hasExtra("EXTRA_LOGOUT_REASON") && resumeSession()) return;

        if (getSupportActionBar() != null) {
            getSupportActionBar().hide();
        }

        setContentView(R.layout.lg_activity_login);

        View root = findViewById(R.id.main);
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

        edtEmail = findViewById(R.id.edtEmail);
        edtPassword = findViewById(R.id.edtPassword);

        Intent launchIntent = getIntent();
        if (savedInstanceState == null && launchIntent != null && launchIntent.hasExtra("EXTRA_LOGOUT_REASON")) {
            String reason = launchIntent.getStringExtra("EXTRA_LOGOUT_REASON");
            if (reason != null && !reason.trim().isEmpty()) {
                android.widget.Toast.makeText(this, reason, android.widget.Toast.LENGTH_LONG).show();
            }
        }

        findViewById(R.id.btnLogin).setOnClickListener(view -> checkLoginInput());

        findViewById(R.id.tvRegister).setOnClickListener(view -> {
            Intent intent = new Intent(LoginActivity.this, RegisterActivity.class);
            startActivity(intent);
        });

        findViewById(R.id.tvForgotPassword).setOnClickListener(view -> {
            Intent intent = new Intent(LoginActivity.this, ForgotPasswordActivity.class);
            startActivity(intent);
        });
    }

    private void checkLoginInput() {
        String email = edtEmail.getText().toString().trim();
        String password = edtPassword.getText().toString();

        if (email.isEmpty()) {
            edtEmail.setError("Vui lòng nhập địa chỉ email");
            edtEmail.requestFocus();
            return;
        }

        if (!Patterns.EMAIL_ADDRESS.matcher(email).matches()) {
            edtEmail.setError("Địa chỉ email không hợp lệ");
            edtEmail.requestFocus();
            return;
        }

        if (password.isEmpty()) {
            edtPassword.setError("Vui lòng nhập mật khẩu");
            edtPassword.requestFocus();
            return;
        }

        com.datezone.app.api.ApiUi.send(this, R.id.btnLogin, false, "POST", "auth/login",
                com.datezone.app.api.ApiUi.data("email", email, "password", password),
                response -> com.datezone.app.api.AuthFlow.signedIn(this, response));
    }

    /**
     * Mở lại app khi vẫn còn phiên đăng nhập (refresh token lưu trong SessionStore, hạn 30 ngày).
     * @return true nếu đã chuyển màn ngay, không cần hiện form đăng nhập.
     */
    private boolean resumeSession() {
        com.datezone.app.api.SessionStore session = new com.datezone.app.api.SessionStore(this);
        if (session.refreshToken().isEmpty()) return false;

        org.json.JSONObject onboarding = session.user().optJSONObject("onboarding");
        if (onboarding != null && onboarding.optBoolean("completed")) {
            // Đã xong hồ sơ: vào thẳng Trang chủ, không cần mạng.
            // Access token hết hạn thì ApiClient tự làm mới; refresh token hết hạn / phiên bị huỷ thì tự về màn này.
            openAndFinish(HomeActivity.class);
            return true;
        }

        // Chưa chắc đã xong hồ sơ (vd thoát giữa lúc điền): hỏi server rồi chuyển đúng màn còn thiếu.
        // Trong lúc chờ vẫn hiện form đăng nhập; lỗi mạng thì ở lại form.
        new com.datezone.app.api.ApiClient(this).request(this, "GET", "users/me", null,
                new com.datezone.app.api.ApiClient.Callback() {
                    @Override public void onSuccess(org.json.JSONObject response) throws Exception {
                        org.json.JSONObject user = response.getJSONObject("data");
                        session.saveUser(user);
                        openAndFinish(com.datezone.app.api.AuthFlow.destination(user));
                    }
                    @Override public void onError(String message) { }
                });
        return false;
    }

    private void openAndFinish(Class<?> screen) {
        Intent intent = new Intent(this, screen);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        finish();
    }
}
