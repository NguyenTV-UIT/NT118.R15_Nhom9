package com.datezone.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.material.bottomsheet.BottomSheetDialog;
import com.google.android.material.card.MaterialCardView;
import com.google.android.material.chip.Chip;

public class AiAssistantManager {

    private static final String PREFS_NAME = "AiAssistantPrefs";
    private static final String KEY_PERMISSION_GRANTED = "ai_permission_granted";

    public static class SuggestionItem {
        String tag;
        String text;

        public SuggestionItem(String tag, String text) {
            this.tag = tag;
            this.text = text;
        }
    }

    // Các bộ gợi ý câu trả lời theo sắc thái
    private static final SuggestionItem[][] NATURAL_BANKS = {
            {
                    new SuggestionItem("Chia sẻ và hỏi lại", "Mình hay đi dạo với thử quán mới. Thảo Điền có quán nào bạn mê nhất?"),
                    new SuggestionItem("Đùa một chút", "Cuối tuần mình đang tuyển vị trí làm mẫu cho nhiếp ảnh gia, còn slot không bạn?"),
                    new SuggestionItem("Gợi ý gặp mặt", "Mình đang thiếu một người chỉ quán ngon ở Thảo Điền. Bữa nào dẫn mình đi nha?")
            },
            {
                    new SuggestionItem("Trải nghiệm", "Cuối tuần mình hay đi cà phê sách hoặc xem phim. Bạn có gợi ý phim nào hay không?"),
                    new SuggestionItem("Thư giãn", "Mình thường dành thời gian nấu ăn và nghe nhạc chill. Bạn hay làm gì để xả stress?"),
                    new SuggestionItem("Hẹn hò nhẹ nhàng", "Cuối tuần này mình dự định ghé quán cà phê xinh xắn, bạn muốn đi cùng không?")
            }
    };

    private static final SuggestionItem[] HUMOROUS_BANK = {
            new SuggestionItem("Tự hào nhẹ", "Cuối tuần mình bận rộn với công việc chính là... ngủ nướng và ăn ngon! 😴"),
            new SuggestionItem("Mời gọi hài hước", "Lên kế hoạch đi chơi nhưng thiếu cạ cứng. Bạn có muốn ứng tuyển không? 😜"),
            new SuggestionItem("Hỏi hóc húa", "Lịch trình cuối tuần của mình phụ thuộc vào việc bạn có rảnh hay không đó! 🙈")
    };

    private static final SuggestionItem[] FLIRTY_BANK = {
            new SuggestionItem("Tán tỉnh ngọt ngào", "Cuối tuần mình làm gì cũng được, miễn là được trò chuyện cùng bạn. ❤️"),
            new SuggestionItem("Gợi ý đáng yêu", "Dự định cuối tuần của mình là chờ tin nhắn của bạn nè. ✨"),
            new SuggestionItem("Hẹn hò tinh tế", "Nghe nói Thảo Điền có nhiều góc đẹp lắm, bạn có muốn đi chụp hình cùng mình không?")
    };

    private static final SuggestionItem[] INVITE_BANK = {
            new SuggestionItem("Rủ đi cà phê", "Cuối tuần này mình ghé quán cà phê xinh ở Thảo Điền, bạn đi cùng mình nhé? ☕"),
            new SuggestionItem("Rủ đi dạo", "Thời tiết cuối tuần đẹp lắm, chiều thứ Bảy mình cùng đi dạo nhé! 🌿"),
            new SuggestionItem("Hẹn hò ăn uống", "Mình biết một quán ăn ngon lắm nè, cuối tuần này mình dẫn bạn đi thử nhen! 🍽️")
    };

    private static int currentNaturalBankIndex = 0;

    public static void attach(Context context, View suggestButton, EditText messageInput, String partnerName) {
        if (suggestButton == null) return;

        String name = (partnerName != null && !partnerName.trim().isEmpty()) ? partnerName : "Grace";

        suggestButton.setOnClickListener(v -> {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            boolean isGranted = prefs.getBoolean(KEY_PERMISSION_GRANTED, false);

            if (!isGranted) {
                showPermissionBottomSheet(context, messageInput, name);
            } else {
                showLoadingAndThenSuggestions(context, messageInput, name);
            }
        });

        // Nhấn giữ nút Trợ lý AI để xem/kiểm thử màn lỗi "Chưa tạo được gợi ý"
        suggestButton.setOnLongClickListener(v -> {
            showErrorBottomSheet(context, messageInput, name);
            return true;
        });
    }

    // BƯỚC 1: Hiện bảng xin phép đọc 10 tin nhắn
    private static void showPermissionBottomSheet(Context context, EditText messageInput, String partnerName) {
        if (context == null) return;

        BottomSheetDialog dialog = new BottomSheetDialog(context);
        View sheetView = LayoutInflater.from(context).inflate(R.layout.ai_assistant_permission_bottom_sheet, null);
        dialog.setContentView(sheetView);

        TextView tvBody1 = sheetView.findViewById(R.id.tvAiPermissionBody1);
        if (tvBody1 != null) {
            tvBody1.setText("Để gợi ý đúng ngữ cảnh, AI sẽ đọc 10 tin gần nhất trong cuộc trò chuyện này, gồm cả tin của " + partnerName + ".");
        }

        View btnAccept = sheetView.findViewById(R.id.btnAiPermissionAccept);
        View btnDecline = sheetView.findViewById(R.id.btnAiPermissionDecline);
        View btnClose = sheetView.findViewById(R.id.btnAiPermissionClose);

        if (btnAccept != null) {
            btnAccept.setOnClickListener(v -> {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putBoolean(KEY_PERMISSION_GRANTED, true).apply();

                dialog.dismiss();
                showLoadingAndThenSuggestions(context, messageInput, partnerName);
            });
        }

        View.OnClickListener dismissListener = v -> dialog.dismiss();
        if (btnDecline != null) btnDecline.setOnClickListener(dismissListener);
        if (btnClose != null) btnClose.setOnClickListener(dismissListener);

        dialog.show();
    }

    // BƯỚC 2: Hiện trạng thái đang phân tích (1.5 giây) -> Tự động chuyển sang BẢNG GỢI Ý
    private static void showLoadingAndThenSuggestions(Context context, EditText messageInput, String partnerName) {
        if (context == null) return;

        BottomSheetDialog loadingDialog = new BottomSheetDialog(context);
        View loadingView = LayoutInflater.from(context).inflate(R.layout.ai_assistant_loading_bottom_sheet, null);
        loadingDialog.setContentView(loadingView);

        Handler handler = new Handler(Looper.getMainLooper());
        final boolean[] isTaskCancelled = {false};

        Runnable finishLoadingTask = () -> {
            if (!isTaskCancelled[0] && loadingDialog.isShowing()) {
                loadingDialog.dismiss();
                showSuggestionsBottomSheet(context, messageInput, partnerName);
            }
        };

        // Khi đóng/hủy bảng bằng bất kỳ cách nào (Hủy, X, bấm ngoài mờ, vuốt Back): Hủy tác vụ ngay lập tức
        Runnable cancelAction = () -> {
            isTaskCancelled[0] = true;
            handler.removeCallbacks(finishLoadingTask);
            if (loadingDialog.isShowing()) {
                loadingDialog.dismiss();
            }
        };

        loadingDialog.setOnCancelListener(d -> cancelAction.run());
        loadingDialog.setOnDismissListener(d -> {
            isTaskCancelled[0] = true;
            handler.removeCallbacks(finishLoadingTask);
        });

        View btnCancel = loadingView.findViewById(R.id.btnAiLoadingCancel);
        View btnClose = loadingView.findViewById(R.id.btnAiLoadingClose);

        if (btnCancel != null) btnCancel.setOnClickListener(v -> cancelAction.run());
        if (btnClose != null) btnClose.setOnClickListener(v -> cancelAction.run());

        loadingDialog.show();
        handler.postDelayed(finishLoadingTask, 1400);
    }

    // MÀN LỖI: Hiển thị khi không kết nối được với trợ lý AI
    public static void showErrorBottomSheet(Context context, EditText messageInput, String partnerName) {
        if (context == null) return;

        BottomSheetDialog dialog = new BottomSheetDialog(context);
        View sheetView = LayoutInflater.from(context).inflate(R.layout.ai_assistant_error_bottom_sheet, null);
        dialog.setContentView(sheetView);

        View btnRetry = sheetView.findViewById(R.id.btnAiErrorRetry);
        View btnWriteSelf = sheetView.findViewById(R.id.btnAiErrorWriteSelf);
        View btnClose = sheetView.findViewById(R.id.btnAiErrorClose);

        if (btnRetry != null) {
            btnRetry.setOnClickListener(v -> {
                dialog.dismiss();
                showLoadingAndThenSuggestions(context, messageInput, partnerName);
            });
        }

        View.OnClickListener dismissAndFocusListener = v -> {
            dialog.dismiss();
            if (messageInput != null) {
                messageInput.requestFocus();
            }
        };

        if (btnWriteSelf != null) btnWriteSelf.setOnClickListener(dismissAndFocusListener);
        if (btnClose != null) btnClose.setOnClickListener(dismissAndFocusListener);

        dialog.show();
    }

    // BƯỚC 3: Bảng gợi ý câu trả lời AI
    private static void showSuggestionsBottomSheet(Context context, EditText messageInput, String partnerName) {
        if (context == null) return;

        BottomSheetDialog dialog = new BottomSheetDialog(context);
        View sheetView = LayoutInflater.from(context).inflate(R.layout.ai_assistant_suggestion_bottom_sheet, null);
        dialog.setContentView(sheetView);

        TextView tvBanner = sheetView.findViewById(R.id.tvAiContextBannerText);
        if (tvBanner != null) {
            tvBanner.setText(partnerName + " đang hỏi cuối tuần của bạn. Trả lời rồi hỏi lại hoặc rủ nhẹ nhé.");
        }

        TextView tvDisclaimer = sheetView.findViewById(R.id.tvAiDisclaimer);
        if (tvDisclaimer != null) {
            tvDisclaimer.setText("AI chỉ đọc 10 tin gần nhất. " + partnerName + " không thấy phần này.");
        }

        MaterialCardView card1 = sheetView.findViewById(R.id.cardAiSuggest1);
        MaterialCardView card2 = sheetView.findViewById(R.id.cardAiSuggest2);
        MaterialCardView card3 = sheetView.findViewById(R.id.cardAiSuggest3);

        TextView tvTag1 = sheetView.findViewById(R.id.tvAiTag1);
        TextView tvSuggest1 = sheetView.findViewById(R.id.tvAiSuggest1);

        TextView tvTag2 = sheetView.findViewById(R.id.tvAiTag2);
        TextView tvSuggest2 = sheetView.findViewById(R.id.tvAiSuggest2);

        TextView tvTag3 = sheetView.findViewById(R.id.tvAiTag3);
        TextView tvSuggest3 = sheetView.findViewById(R.id.tvAiSuggest3);

        Chip chipNatural = sheetView.findViewById(R.id.chipToneNatural);
        Chip chipHumorous = sheetView.findViewById(R.id.chipToneHumorous);
        Chip chipFlirty = sheetView.findViewById(R.id.chipToneFlirty);
        Chip chipInvite = sheetView.findViewById(R.id.chipToneInvite);

        // Load nhóm gợi ý ban đầu (Tự nhiên)
        bindSuggestionCards(NATURAL_BANKS[currentNaturalBankIndex], tvTag1, tvSuggest1, tvTag2, tvSuggest2, tvTag3, tvSuggest3);

        // Xử lý chọn chip sắc thái
        if (chipNatural != null) chipNatural.setOnClickListener(v -> bindSuggestionCards(NATURAL_BANKS[currentNaturalBankIndex], tvTag1, tvSuggest1, tvTag2, tvSuggest2, tvTag3, tvSuggest3));
        if (chipHumorous != null) chipHumorous.setOnClickListener(v -> bindSuggestionCards(HUMOROUS_BANK, tvTag1, tvSuggest1, tvTag2, tvSuggest2, tvTag3, tvSuggest3));
        if (chipFlirty != null) chipFlirty.setOnClickListener(v -> bindSuggestionCards(FLIRTY_BANK, tvTag1, tvSuggest1, tvTag2, tvSuggest2, tvTag3, tvSuggest3));
        if (chipInvite != null) chipInvite.setOnClickListener(v -> bindSuggestionCards(INVITE_BANK, tvTag1, tvSuggest1, tvTag2, tvSuggest2, tvTag3, tvSuggest3));

        // Xử lý bấm chọn thẻ gợi ý
        setupCardClickListener(card1, tvSuggest1, messageInput, context, dialog);
        setupCardClickListener(card2, tvSuggest2, messageInput, context, dialog);
        setupCardClickListener(card3, tvSuggest3, messageInput, context, dialog);

        View btnClose = sheetView.findViewById(R.id.btnAiClose);
        if (btnClose != null) btnClose.setOnClickListener(v -> dialog.dismiss());

        View btnRefresh = sheetView.findViewById(R.id.btnAiRefresh);
        if (btnRefresh != null) {
            btnRefresh.setOnClickListener(v -> {
                currentNaturalBankIndex = (currentNaturalBankIndex + 1) % NATURAL_BANKS.length;
                if (chipNatural != null) chipNatural.setChecked(true);
                bindSuggestionCards(NATURAL_BANKS[currentNaturalBankIndex], tvTag1, tvSuggest1, tvTag2, tvSuggest2, tvTag3, tvSuggest3);
                Toast.makeText(context, "Đã cập nhật gợi ý AI mới! ✨", Toast.LENGTH_SHORT).show();
            });
        }

        dialog.show();
    }

    private static void setupCardClickListener(MaterialCardView card, TextView tvText, EditText messageInput, Context context, BottomSheetDialog dialog) {
        if (card == null || tvText == null) return;
        card.setOnClickListener(v -> {
            CharSequence suggestedText = tvText.getText();
            dialog.dismiss();

            if (messageInput == null || context == null) return;

            String currentText = messageInput.getText().toString().trim();

            if (currentText.isEmpty()) {
                applyTextToInput(messageInput, suggestedText.toString());
                Toast.makeText(context, "Đã điền gợi ý AI vào ô nhập! ✨", Toast.LENGTH_SHORT).show();
            } else {
                new com.google.android.material.dialog.MaterialAlertDialogBuilder(context)
                        .setTitle("Ghi đè nội dung tin nhắn?")
                        .setMessage("Ô nhập tin nhắn đang có sẵn nội dung. Bạn muốn ghi đè bằng gợi ý từ AI hay nối thêm vào cuối?")
                        .setPositiveButton("Ghi đè", (dialogInterface, i) -> {
                            applyTextToInput(messageInput, suggestedText.toString());
                            Toast.makeText(context, "Đã ghi đè tin nhắn bằng gợi ý AI! ✨", Toast.LENGTH_SHORT).show();
                        })
                        .setNeutralButton("Nối vào cuối", (dialogInterface, i) -> {
                            String combined = messageInput.getText().toString() + " " + suggestedText;
                            applyTextToInput(messageInput, combined);
                            Toast.makeText(context, "Đã nối gợi ý AI vào cuối tin nhắn! ✨", Toast.LENGTH_SHORT).show();
                        })
                        .setNegativeButton("Hủy", (dialogInterface, i) -> dialogInterface.dismiss())
                        .show();
            }
        });
    }

    private static void applyTextToInput(EditText input, String text) {
        if (input == null) return;
        input.setText(text);
        input.setSelection(input.getText().length());
        input.requestFocus();
    }

    private static void bindSuggestionCards(SuggestionItem[] items, TextView tag1, TextView text1, TextView tag2, TextView text2, TextView tag3, TextView text3) {
        if (items == null) return;
        if (items.length > 0) {
            if (tag1 != null) tag1.setText(items[0].tag);
            if (text1 != null) text1.setText(items[0].text);
        }
        if (items.length > 1) {
            if (tag2 != null) tag2.setText(items[1].tag);
            if (text2 != null) text2.setText(items[1].text);
        }
        if (items.length > 2) {
            if (tag3 != null) tag3.setText(items[2].tag);
            if (text3 != null) text3.setText(items[2].text);
        }
    }
}
