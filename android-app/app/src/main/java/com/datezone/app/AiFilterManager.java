package com.datezone.app;

import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.material.chip.Chip;
import com.google.android.material.chip.ChipGroup;
import com.google.android.material.slider.RangeSlider;
import com.google.android.material.slider.Slider;

import java.util.Arrays;

public class AiFilterManager {

    private static boolean isGenerating = false;

    public static void attach(FiltersActivity activity, View aiButton) {
        if (aiButton == null || activity == null) return;

        aiButton.setOnClickListener(v -> generateAiFilter(activity));
    }

    public static void generateAiFilter(FiltersActivity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        if (isGenerating) return; // Không cho tạo hai lần đồng thời

        isGenerating = true;
        final boolean[] isCancelled = {false};

        // Hộp thoại AI đang tạo bộ lọc
        Dialog dialog = new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setContentView(R.layout.ai_filter_dialog_loading);

        if (dialog.getWindow() != null) {
            dialog.getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        }
        dialog.setCanceledOnTouchOutside(true);
        dialog.setCancelable(true);

        Handler handler = new Handler(Looper.getMainLooper());

        // Tác vụ sau khi hoàn thành tạo bộ lọc bằng AI (giả lập 1.8 giây phân tích hồ sơ)
        Runnable finishTask = () -> {
            if (isCancelled[0] || activity.isFinishing() || activity.isDestroyed()) {
                isGenerating = false;
                return;
            }

            if (dialog.isShowing()) {
                dialog.dismiss();
            }
            isGenerating = false;

            try {
                applyAiSuggestedFilters(activity);
                Toast.makeText(activity, "AI đã tạo gợi ý bộ lọc từ hồ sơ của bạn! ✨", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(activity, "Chưa tạo được bộ lọc, hãy thử lại", Toast.LENGTH_SHORT).show();
            }
        };

        // Hủy tác vụ khi người dùng bấm Hủy, bấm ra ngoài hoặc Back
        Runnable cancelAction = () -> {
            isCancelled[0] = true;
            isGenerating = false;
            handler.removeCallbacks(finishTask);
            if (dialog.isShowing()) {
                dialog.dismiss();
            }
        };

        dialog.setOnCancelListener(d -> cancelAction.run());
        dialog.setOnDismissListener(d -> {
            isCancelled[0] = true;
            isGenerating = false;
            handler.removeCallbacks(finishTask);
        });

        TextView btnCancel = dialog.findViewById(R.id.btnAiFilterCancel);
        if (btnCancel != null) {
            btnCancel.setOnClickListener(v -> cancelAction.run());
        }

        dialog.show();
        handler.postDelayed(finishTask, 1800);
    }

    private static void applyAiSuggestedFilters(FiltersActivity activity) {
        if (activity == null) return;

        // 1. Khoảng cách gợi ý AI: 25 km
        Slider sliderDistance = activity.findViewById(R.id.sliderFiltersDistance);
        if (sliderDistance != null) {
            sliderDistance.setValue(25f);
        }

        // 2. Độ tuổi gợi ý AI: 20 - 28 tuổi
        RangeSlider sliderAge = activity.findViewById(R.id.sliderFiltersAge);
        if (sliderAge != null) {
            sliderAge.setValues(20f, 28f);
        }

        // 3. Chiều cao gợi ý AI: 155 - 178 cm
        RangeSlider sliderHeight = activity.findViewById(R.id.sliderFiltersHeight);
        if (sliderHeight != null) {
            sliderHeight.setValues(155f, 178f);
        }

        // 4. Cân nặng gợi ý AI: 45 - 72 kg
        RangeSlider sliderWeight = activity.findViewById(R.id.sliderFiltersWeight);
        if (sliderWeight != null) {
            sliderWeight.setValues(45f, 72f);
        }

        // 5. Chọn gợi ý Đang tìm kiếm (Nghiêm túc, Lâu dài)
        ChipGroup groupRelationship = activity.findViewById(R.id.chipGroupFiltersRelationship);
        if (groupRelationship != null) {
            for (int i = 0; i < groupRelationship.getChildCount(); i++) {
                View child = groupRelationship.getChildAt(i);
                if (child instanceof Chip) {
                    Chip chip = (Chip) child;
                    String text = chip.getText().toString().toLowerCase();
                    if (text.contains("nghiêm túc") || text.contains("lâu dài")) {
                        chip.setChecked(true);
                    }
                }
            }
        }

        // 6. Chọn gợi ý Sở thích đầu tiên
        ChipGroup groupInterests = activity.findViewById(R.id.chipGroupFiltersInterests);
        if (groupInterests != null) {
            int selectCount = Math.min(3, groupInterests.getChildCount());
            for (int i = 0; i < selectCount; i++) {
                View child = groupInterests.getChildAt(i);
                if (child instanceof Chip) {
                    ((Chip) child).setChecked(true);
                }
            }
        }
    }
}
