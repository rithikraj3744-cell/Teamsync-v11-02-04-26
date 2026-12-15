package in.teamsync.portal;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name="PcdpApp")
public final class PcdpApp extends Plugin {
    @PluginMethod public void open(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String target = PcdpLauncher.open(getActivity());
            if ("unavailable".equals(target)) {
                call.reject("Could not open PCDP or Google Play.");
                return;
            }
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        });
    }
}
