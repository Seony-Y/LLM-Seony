package com.seony.assistant;

import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.ServerPath;

import java.io.File;

public class MainActivity extends BridgeActivity {
	@Override
	public void onCreate(Bundle savedInstanceState) {
		registerPlugin(AppUpdatePlugin.class);
		registerPlugin(LocalLlmPlugin.class);
		registerPlugin(DeviceActionsPlugin.class);
		registerPlugin(RoomWidgetPlugin.class);
		registerPlugin(QuickRemindersPlugin.class);
		registerPlugin(GoogleSignInPlugin.class);
		File bundle = BundleStore.INSTANCE.launch(this);
		if (bundle != null) {
			bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH, bundle.getAbsolutePath()));
		}
		super.onCreate(savedInstanceState);

		// 창을 열 때 화면이 방문 기록을 하나 쌓아 두므로, 뒤로 가기는 그 기록을 되돌려 창만 닫는다.
		// 되돌릴 기록이 없을 때만 원래대로 앱을 나간다.
		getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
			@Override
			public void handleOnBackPressed() {
				WebView webView = getBridge() == null ? null : getBridge().getWebView();
				if (webView != null && webView.canGoBack()) {
					webView.goBack();
					return;
				}
				setEnabled(false);
				getOnBackPressedDispatcher().onBackPressed();
				setEnabled(true);
			}
		});
	}
}
