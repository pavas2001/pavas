package in.pixberry.labels;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PixberryPrinterPlugin.class); // Bluetooth, USB and Android print for the labels page
        super.onCreate(savedInstanceState);
    }
}
