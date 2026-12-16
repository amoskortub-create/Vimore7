package cfd.mediatech.vimore;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.text.InputType;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.EditText;

import androidx.core.app.ActivityCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity {
	private static final int PERMISSIONS_REQUEST_CODE = 100;
	private static final int WEB_PERMISSION_REQUEST_CODE = 101;
	private static final int GEO_PERMISSION_REQUEST_CODE = 102;

	private PermissionRequest pendingWebPermissionRequest;
	private String pendingGeoOrigin;
	private GeolocationPermissions.Callback pendingGeoCallback;
	private final ExecutorService adsFileCopyExecutor = Executors.newSingleThreadExecutor();
	private static final long ADS_CACHE_MAX_AGE_MS = 2L * 60L * 60L * 1000L;

	@Override
	public void onCreate(android.os.Bundle savedInstanceState) {
		super.onCreate(savedInstanceState);
		createNotificationChannel();
		configureWebViewCachingAndPermissions();
		requestAllAppPermissions();
	}

	@Override
	public void onResume() {
		super.onResume();
		updateWebViewCacheMode();
	}

	private void configureWebViewCachingAndPermissions() {
		if (getBridge() == null || getBridge().getWebView() == null) return;
		WebView webView = getBridge().getWebView();
		webView.setFocusable(true);
		webView.setFocusableInTouchMode(true);
		WebSettings settings = webView.getSettings();
		settings.setDomStorageEnabled(true);
		settings.setDatabaseEnabled(true);
		settings.setGeolocationEnabled(true);
		settings.setAllowFileAccess(true);
		settings.setAllowContentAccess(true);
		settings.setMediaPlaybackRequiresUserGesture(false);
		updateWebViewCacheMode();
		webView.addJavascriptInterface(new ViMoreNativeAudioBridge(), "ViMoreNativeAudio");
		webView.setWebChromeClient(new ViMoreWebChromeClient(getBridge()));
		getBridge().setWebViewClient(new ViMoreWebViewClient(getBridge()));
	}

	protected void configureNativeEditTextKeyboard(EditText editText, boolean isSensitive) {
		if (editText == null) return;
		if (isSensitive) {
			editText.setInputType(
				InputType.TYPE_CLASS_TEXT |
				InputType.TYPE_TEXT_VARIATION_PASSWORD |
				InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
			);
		} else {
			editText.setInputType(
				InputType.TYPE_CLASS_TEXT |
				InputType.TYPE_TEXT_FLAG_AUTO_CORRECT |
				InputType.TYPE_TEXT_FLAG_AUTO_COMPLETE |
				InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
			);
		}
	}

	private void injectKeyboardSuggestionsScript(WebView webView) {
		if (webView == null) return;
		String script = "(function(){"
			+ "if(window.__vimoreKeyboardPatchInstalled)return;"
			+ "window.__vimoreKeyboardPatchInstalled=true;"
			+ "var SENSITIVE_RE=/•|password|contraseña|mot de passe|senha|كلمة المرور|密码|digit pin|\\botp\\b|verification code|security pin/i;"
			+ "var NON_TEXT={file:1,checkbox:1,radio:1,range:1,date:1,time:1,'datetime-local':1,month:1,week:1,color:1,hidden:1,submit:1,button:1,reset:1,image:1};"
			+ "function applyAttrs(el){"
			+ "if(!el||el.nodeType!==1)return;"
			+ "var tag=el.tagName;"
			+ "if(tag==='TEXTAREA'){"
			+ "el.setAttribute('autocorrect','on');"
			+ "if(!el.getAttribute('autocomplete')||el.getAttribute('autocomplete')==='off')el.setAttribute('autocomplete','on');"
			+ "if(!el.getAttribute('autocapitalize'))el.setAttribute('autocapitalize','sentences');"
			+ "el.setAttribute('spellcheck','true');"
			+ "el.spellcheck=true;"
			+ "return;"
			+ "}"
			+ "if(tag==='INPUT'){"
			+ "var t=(el.getAttribute('type')||'text').toLowerCase();"
			+ "if(NON_TEXT[t])return;"
			+ "var ac=(el.getAttribute('autocomplete')||'').toLowerCase();"
			+ "var ph=el.getAttribute('placeholder')||'';"
			+ "var im=(el.getAttribute('inputmode')||'').toLowerCase();"
			+ "var ml=el.maxLength;"
			+ "var isPinOrOtp=ac.indexOf('one-time-code')!==-1||(im==='numeric'&&ml>0&&ml<=8)||/digit pin|\\botp\\b|verification code|security pin/i.test(ph);"
			+ "var isSensitive=isPinOrOtp||t==='password'||ac.indexOf('password')!==-1||ac==='off'||SENSITIVE_RE.test(ph);"
			+ "if(isSensitive){"
			+ "el.setAttribute('autocorrect','off');"
			+ "el.setAttribute('autocapitalize','none');"
			+ "el.setAttribute('spellcheck','false');"
			+ "el.spellcheck=false;"
			+ "if(!ac)el.setAttribute('autocomplete',isPinOrOtp?'one-time-code':'off');"
			+ "return;"
			+ "}"
			+ "var isIdent=t==='email'||t==='url';"
			+ "el.setAttribute('autocorrect',isIdent?'off':'on');"
			+ "if(!ac||ac==='off')el.setAttribute('autocomplete','on');"
			+ "el.setAttribute('autocapitalize',isIdent?'none':'sentences');"
			+ "el.setAttribute('spellcheck',isIdent?'false':'true');"
			+ "el.spellcheck=!isIdent;"
			+ "}"
			+ "}"
			+ "document.addEventListener('focusin',function(e){applyAttrs(e.target);},true);"
			+ "document.querySelectorAll('input,textarea').forEach(applyAttrs);"
			+ "if(window.MutationObserver){"
			+ "new MutationObserver(function(muts){"
			+ "for(var i=0;i<muts.length;i++){"
			+ "var nodes=muts[i].addedNodes;"
			+ "for(var j=0;j<nodes.length;j++){"
			+ "var n=nodes[j];"
			+ "if(n&&n.nodeType===1){"
			+ "applyAttrs(n);"
			+ "if(n.querySelectorAll)n.querySelectorAll('input,textarea').forEach(applyAttrs);"
			+ "}"
			+ "}"
			+ "}"
			+ "}).observe(document.documentElement,{childList:true,subtree:true});"
			+ "}"
			+ "})();";
		webView.post(() -> webView.evaluateJavascript(script, null));
	}

	private class ViMoreWebViewClient extends BridgeWebViewClient {
		ViMoreWebViewClient(Bridge bridge) {
			super(bridge);
		}

		@Override
		public void onPageFinished(WebView view, String url) {
			super.onPageFinished(view, url);
			injectKeyboardSuggestionsScript(view);
		}
	}

	private class ViMoreNativeAudioBridge {
		@JavascriptInterface
		public void setVoiceMode(final boolean active, final boolean useSpeaker) {
			runOnUiThread(() -> applyNativeVoiceAudioMode(active, useSpeaker));
		}
	}

	private void applyNativeVoiceAudioMode(boolean active, boolean useSpeaker) {
		try {
			AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
			if (am == null) return;

			if (active) {
				am.setMode(AudioManager.MODE_IN_COMMUNICATION);
				boolean hasExternalHeadset = false;
				AudioDeviceInfo[] outputs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
				for (AudioDeviceInfo dev : outputs) {
					int type = dev.getType();
					if (
						type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
						type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
						type == AudioDeviceInfo.TYPE_USB_HEADSET ||
						type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
						type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
					) {
						hasExternalHeadset = true;
						break;
					}
				}

				boolean routeToSpeaker = useSpeaker && !hasExternalHeadset;
				if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
					if (routeToSpeaker) {
						for (AudioDeviceInfo commDev : am.getAvailableCommunicationDevices()) {
							if (commDev.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
								am.setCommunicationDevice(commDev);
								break;
							}
						}
					} else {
						am.clearCommunicationDevice();
					}
				} else {
					am.setSpeakerphoneOn(routeToSpeaker);
				}
			} else {
				if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
					am.clearCommunicationDevice();
				}
				am.setSpeakerphoneOn(false);
				am.setMode(AudioManager.MODE_NORMAL);
			}
		} catch (Exception ignored) {
			// Ignore audio routing errors on restricted OEM devices
		}
	}

	private void updateWebViewCacheMode() {
		if (getBridge() == null || getBridge().getWebView() == null) return;
		WebSettings settings = getBridge().getWebView().getSettings();
		settings.setCacheMode(
			isNetworkAvailable() ? WebSettings.LOAD_DEFAULT : WebSettings.LOAD_CACHE_ELSE_NETWORK
		);
	}

	private boolean isNetworkAvailable() {
		ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
		if (cm == null) return true;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
			Network network = cm.getActiveNetwork();
			if (network == null) return false;
			NetworkCapabilities caps = cm.getNetworkCapabilities(network);
			return caps != null && (
				caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
				caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
				caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
				caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
			);
		}
		android.net.NetworkInfo info = cm.getActiveNetworkInfo();
		return info != null && info.isConnected();
	}

	private void createNotificationChannel() {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			NotificationChannel channel = new NotificationChannel(
				"vimore_default_v2",
				"ViMore notifications",
				NotificationManager.IMPORTANCE_DEFAULT
			);
			channel.setDescription("Messages, activity, and updates from ViMore");
			channel.setSound(
				RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
				new AudioAttributes.Builder()
					.setUsage(AudioAttributes.USAGE_NOTIFICATION)
					.setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
					.build()
			);
			NotificationChannel callsChannel = new NotificationChannel(
				"vimore_calls_v2",
				"Incoming calls",
				NotificationManager.IMPORTANCE_HIGH
			);
			callsChannel.setDescription("Incoming ViMore audio and video calls");
			callsChannel.setSound(
				RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
				new AudioAttributes.Builder()
					.setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
					.setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
					.build()
			);
			callsChannel.enableVibration(true);
			NotificationManager manager = getSystemService(NotificationManager.class);
			if (manager != null) {
				manager.createNotificationChannel(channel);
				manager.createNotificationChannel(callsChannel);
			}
		}
	}

	private void requestAllAppPermissions() {
		if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
			return;
		}

		ArrayList<String> needed = new ArrayList<>();
		ArrayList<String> requested = new ArrayList<>();

		requested.add(Manifest.permission.CAMERA);
		requested.add(Manifest.permission.RECORD_AUDIO);
		requested.add(Manifest.permission.ACCESS_COARSE_LOCATION);
		requested.add(Manifest.permission.ACCESS_FINE_LOCATION);

		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
			requested.add(Manifest.permission.POST_NOTIFICATIONS);
			requested.add(Manifest.permission.READ_MEDIA_IMAGES);
			requested.add(Manifest.permission.READ_MEDIA_VIDEO);
			requested.add(Manifest.permission.READ_MEDIA_AUDIO);
		} else {
			requested.add(Manifest.permission.READ_EXTERNAL_STORAGE);
			if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.S_V2) {
				requested.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
			}
		}

		for (String permission : requested) {
			if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
				needed.add(permission);
			}
		}

		if (!needed.isEmpty()) {
			ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), PERMISSIONS_REQUEST_CODE);
		}
	}

	private File getAdsUploadCacheDir() {
		File dir = new File(getCacheDir(), "ads_upload");
		if (!dir.exists()) {
			dir.mkdirs();
		}
		return dir;
	}

	private void pruneOldAdsCacheFiles(File dir) {
		try {
			File[] existing = dir.listFiles();
			if (existing == null) return;
			long cutoff = System.currentTimeMillis() - ADS_CACHE_MAX_AGE_MS;
			for (File f : existing) {
				if (f.isFile() && f.lastModified() < cutoff) {
					//noinspection ResultOfMethodCallIgnored
					f.delete();
				}
			}
		} catch (Exception ignored) {
			// Best-effort cache cleanup
		}
	}

	private String resolveSafeFileName(ContentResolver resolver, Uri uri, int index) {
		String displayName = null;
		try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
			if (cursor != null && cursor.moveToFirst()) {
				int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
				if (idx >= 0) {
					displayName = cursor.getString(idx);
				}
			}
		} catch (Exception ignored) {
			// Fallback below
		}

		if (displayName == null || displayName.trim().isEmpty()) {
			String seg = uri.getLastPathSegment();
			displayName = (seg != null && !seg.trim().isEmpty()) ? seg : ("ad_media_" + index);
		}

		String safeName = displayName.replaceAll("[^a-zA-Z0-9._-]", "_");
		if (!safeName.contains(".")) {
			String mime = null;
			try {
				mime = resolver.getType(uri);
			} catch (Exception ignored) {
				// Ignore
			}
			String ext = mime != null ? MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) : null;
			if (ext != null && !ext.isEmpty()) {
				safeName = safeName + "." + ext;
			}
		}
		return System.currentTimeMillis() + "_" + index + "_" + safeName;
	}

	private Uri copyUriToLocalAdsCache(Uri uri, int index) {
		if (uri == null) return null;
		String scheme = uri.getScheme();
		if ("file".equalsIgnoreCase(scheme)) {
			return uri;
		}
		ContentResolver resolver = getContentResolver();
		try {
			resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
		} catch (Exception ignored) {
			// Temporary content:// grants (e.g. Google Photos / MediaStore) may reject persistable flags; immediate copy still preserves bytes
		}

		File cacheDir = getAdsUploadCacheDir();
		File destFile = new File(cacheDir, resolveSafeFileName(resolver, uri, index));
		try (InputStream in = resolver.openInputStream(uri)) {
			if (in == null) return uri;
			try (FileOutputStream out = new FileOutputStream(destFile)) {
				byte[] buffer = new byte[64 * 1024];
				int read;
				long total = 0;
				while ((read = in.read(buffer)) != -1) {
					out.write(buffer, 0, read);
					total += read;
				}
				out.flush();
				if (total > 0) {
					return Uri.fromFile(destFile);
				}
			}
		} catch (Exception ignored) {
			// Fallback to original URI if local copy fails
		}
		if (destFile.exists()) {
			//noinspection ResultOfMethodCallIgnored
			destFile.delete();
		}
		return uri;
	}

	private class ViMoreWebChromeClient extends BridgeWebChromeClient {
		ViMoreWebChromeClient(com.getcapacitor.Bridge bridge) {
			super(bridge);
		}

		@Override
		public boolean onShowFileChooser(
			WebView webView,
			final ValueCallback<Uri[]> filePathCallback,
			FileChooserParams fileChooserParams
		) {
			if (filePathCallback == null) {
				return super.onShowFileChooser(webView, null, fileChooserParams);
			}

			ValueCallback<Uri[]> wrappedCallback = new ValueCallback<Uri[]>() {
				@Override
				public void onReceiveValue(final Uri[] uris) {
					if (uris == null || uris.length == 0) {
						filePathCallback.onReceiveValue(uris);
						return;
					}
					try {
						adsFileCopyExecutor.execute(() -> {
							pruneOldAdsCacheFiles(getAdsUploadCacheDir());
							Uri[] copied = new Uri[uris.length];
							for (int i = 0; i < uris.length; i++) {
								copied[i] = copyUriToLocalAdsCache(uris[i], i);
							}
							runOnUiThread(() -> filePathCallback.onReceiveValue(copied));
						});
					} catch (Exception ignored) {
						filePathCallback.onReceiveValue(uris);
					}
				}
			};

			return super.onShowFileChooser(webView, wrappedCallback, fileChooserParams);
		}

		@Override
		public void onPermissionRequest(PermissionRequest request) {
			boolean needsAudio = false;
			boolean needsCamera = false;
			for (String resource : request.getResources()) {
				if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) needsAudio = true;
				if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needsCamera = true;
			}

			if (!needsAudio && !needsCamera) {
				request.grant(request.getResources());
				return;
			}

			boolean audioGranted = !needsAudio || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
			boolean cameraGranted = !needsCamera || checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
			if (audioGranted && cameraGranted) {
				request.grant(request.getResources());
				return;
			}

			pendingWebPermissionRequest = request;
			ArrayList<String> permissions = new ArrayList<>();
			if (needsAudio && !audioGranted) permissions.add(Manifest.permission.RECORD_AUDIO);
			if (needsCamera && !cameraGranted) permissions.add(Manifest.permission.CAMERA);
			ActivityCompat.requestPermissions(MainActivity.this, permissions.toArray(new String[0]), WEB_PERMISSION_REQUEST_CODE);
		}

		@Override
		public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
			if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
				checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
				checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
				callback.invoke(origin, true, false);
				return;
			}
			pendingGeoOrigin = origin;
			pendingGeoCallback = callback;
			ActivityCompat.requestPermissions(
				MainActivity.this,
				new String[] {
					Manifest.permission.ACCESS_FINE_LOCATION,
					Manifest.permission.ACCESS_COARSE_LOCATION
				},
				GEO_PERMISSION_REQUEST_CODE
			);
		}
	}

	@Override
	public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
		if (requestCode == WEB_PERMISSION_REQUEST_CODE && pendingWebPermissionRequest != null) {
			boolean granted = grantResults.length > 0;
			for (int result : grantResults) {
				granted = granted && result == PackageManager.PERMISSION_GRANTED;
			}
			if (granted) pendingWebPermissionRequest.grant(pendingWebPermissionRequest.getResources());
			else pendingWebPermissionRequest.deny();
			pendingWebPermissionRequest = null;
			return;
		}
		if (requestCode == GEO_PERMISSION_REQUEST_CODE && pendingGeoCallback != null) {
			boolean granted = false;
			for (int result : grantResults) {
				if (result == PackageManager.PERMISSION_GRANTED) {
					granted = true;
					break;
				}
			}
			pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
			pendingGeoOrigin = null;
			pendingGeoCallback = null;
			return;
		}
		super.onRequestPermissionsResult(requestCode, permissions, grantResults);
	}

	@Override
	public void onDestroy() {
		applyNativeVoiceAudioMode(false, false);
		adsFileCopyExecutor.shutdown();
		super.onDestroy();
	}

	@Override
	public void onBackPressed() {
		if (getBridge() != null && getBridge().getWebView().canGoBack()) {
			getBridge().getWebView().goBack();
			return;
		}

		super.onBackPressed();
	}
}
