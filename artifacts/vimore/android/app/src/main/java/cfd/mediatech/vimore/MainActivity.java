package cfd.mediatech.vimore;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;

import androidx.core.app.ActivityCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.util.ArrayList;

public class MainActivity extends BridgeActivity {
	private static final int PERMISSIONS_REQUEST_CODE = 100;
	private static final int WEB_PERMISSION_REQUEST_CODE = 101;
	private static final int GEO_PERMISSION_REQUEST_CODE = 102;

	private PermissionRequest pendingWebPermissionRequest;
	private String pendingGeoOrigin;
	private GeolocationPermissions.Callback pendingGeoCallback;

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
		WebSettings settings = getBridge().getWebView().getSettings();
		settings.setDomStorageEnabled(true);
		settings.setDatabaseEnabled(true);
		settings.setGeolocationEnabled(true);
		settings.setAllowFileAccess(true);
		settings.setAllowContentAccess(true);
		settings.setMediaPlaybackRequiresUserGesture(false);
		updateWebViewCacheMode();
		getBridge().getWebView().addJavascriptInterface(new ViMoreNativeAudioBridge(), "ViMoreNativeAudio");
		getBridge().getWebView().setWebChromeClient(new ViMoreWebChromeClient(getBridge()));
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

	private class ViMoreWebChromeClient extends BridgeWebChromeClient {
		ViMoreWebChromeClient(com.getcapacitor.Bridge bridge) {
			super(bridge);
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
