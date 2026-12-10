package com.datezone.app;

import android.view.View;

/**
 * Nút "Lọc bằng AI" ở màn Bộ lọc.
 *
 * Không tự đặt giá trị mẫu nữa: bấm nút = bật "Gợi ý bằng AI" rồi áp dụng bộ lọc hiện tại.
 * HomeActivity gọi GET /home/search?...&ai=true[&aiQuery=...]; backend (modules/home/ai, Gemini)
 * chọn và xếp hạng ứng viên, trả meta.ai để Home hiện trạng thái. Chưa có key / AI lỗi thì
 * backend tự trả kết quả thuật toán gốc.
 */
public final class AiFilterManager {

    private AiFilterManager() { }

    public static void attach(FiltersActivity activity, View aiButton) {
        if (aiButton == null || activity == null) return;
        aiButton.setOnClickListener(v -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            activity.applyWithAi();
        });
    }
}
