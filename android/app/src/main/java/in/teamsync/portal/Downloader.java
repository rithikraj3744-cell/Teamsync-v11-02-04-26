package in.teamsync.portal;

import android.app.Activity;
import android.content.Intent;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.OutputStream;

@CapacitorPlugin(name="Downloader")
public class Downloader extends Plugin {
    @PluginMethod public void saveFile(PluginCall call) {
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("mimeType", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("fileName", "report"));
        startActivityForResult(call,picker,"save");
    }
    @ActivityCallback private void save(PluginCall call, ActivityResult result) {
        if(call==null) return;
        Intent data=result.getData();
        if(result.getResultCode()!=Activity.RESULT_OK || data==null || data.getData()==null) { call.reject("Save cancelled"); return; }
        try(OutputStream out=getContext().getContentResolver().openOutputStream(data.getData())) {
            if(out==null) throw new java.io.IOException("No output stream");
            out.write(Base64.decode(call.getString("data", ""),Base64.DEFAULT));
        } catch(Exception e) { call.reject("Could not save the report",e); return; }
        call.resolve();
    }
}
