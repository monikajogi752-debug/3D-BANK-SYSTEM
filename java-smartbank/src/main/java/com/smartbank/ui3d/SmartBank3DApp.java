package com.smartbank.ui3d;

import javafx.animation.Animation;
import javafx.animation.RotateTransition;
import javafx.application.Application;
import javafx.geometry.Insets;
import javafx.geometry.Pos;
import javafx.scene.Group;
import javafx.scene.PerspectiveCamera;
import javafx.scene.PointLight;
import javafx.scene.Scene;
import javafx.scene.SceneAntialiasing;
import javafx.scene.SubScene;
import javafx.scene.control.Button;
import javafx.scene.control.Label;
import javafx.scene.layout.BorderPane;
import javafx.scene.layout.HBox;
import javafx.scene.layout.VBox;
import javafx.scene.paint.Color;
import javafx.scene.paint.PhongMaterial;
import javafx.scene.shape.Box;
import javafx.scene.shape.Cylinder;
import javafx.scene.transform.Rotate;
import javafx.stage.Stage;
import javafx.util.Duration;

/**
 * JavaFX 3D Entry Point for 3D SmartBank – Innovative Online Banking Management System.
 * Renders an interactive 3D Armored Vault & Metallic SmartBank Card with Phong PBR lighting.
 */
public class SmartBank3DApp extends Application {

    private boolean darkMode = true;

    @Override
    public void start(Stage primaryStage) {
        Group vault3D = build3DVaultAssembly();

        PerspectiveCamera camera = new PerspectiveCamera(true);
        camera.setNearClip(0.1);
        camera.setFarClip(2000.0);
        camera.setTranslateZ(-420);

        SubScene subScene = new SubScene(vault3D, 640, 440, true, SceneAntialiasing.BALANCED);
        subScene.setFill(Color.web("#060D1F"));
        subScene.setCamera(camera);

        Label title = new Label("3D SmartBank – Security Vault");
        title.setStyle("-fx-font-size: 24px; -fx-font-weight: bold; -fx-text-fill: white;");

        Label subtitle = new Label("BCrypt Auth · OTP 2FA · BigDecimal JDBC Ledger · JavaFX 3D");
        subtitle.setStyle("-fx-font-size: 13px; -fx-text-fill: #22D3EE;");

        Button themeBtn = new Button("Toggle Light/Dark Mode");
        Button enterBtn = new Button("Enter Banking Dashboard");
        enterBtn.setStyle("-fx-background-color: #1D4ED8; -fx-text-fill: white; -fx-font-weight: bold; -fx-padding: 10 20;");

        BorderPane root = new BorderPane();
        root.setStyle("-fx-background-color: #091229;");

        themeBtn.setOnAction(e -> {
            darkMode = !darkMode;
            subScene.setFill(Color.web(darkMode ? "#060D1F" : "#EEF3FA"));
            root.setStyle(darkMode ? "-fx-background-color: #091229;" : "-fx-background-color: #F8FAFC;");
            title.setStyle(darkMode
                ? "-fx-font-size: 24px; -fx-font-weight: bold; -fx-text-fill: white;"
                : "-fx-font-size: 24px; -fx-font-weight: bold; -fx-text-fill: #0B1736;");
        });

        HBox controls = new HBox(12, enterBtn, themeBtn);
        controls.setAlignment(Pos.CENTER);

        VBox bottomBar = new VBox(12, title, subtitle, controls);
        bottomBar.setAlignment(Pos.CENTER);
        bottomBar.setPadding(new Insets(20));

        root.setCenter(subScene);
        root.setBottom(bottomBar);

        Scene scene = new Scene(root, 1080, 720, true);
        primaryStage.setTitle("3D SmartBank – Online Banking Management System");
        primaryStage.setScene(scene);
        primaryStage.show();
    }

    private Group build3DVaultAssembly() {
        Group assembly = new Group();

        PhongMaterial navyAlloy = new PhongMaterial(Color.web("#0F2557"));
        navyAlloy.setSpecularColor(Color.web("#60A5FA"));

        PhongMaterial goldMaterial = new PhongMaterial(Color.web("#D4AF37"));
        goldMaterial.setSpecularColor(Color.web("#FEF08A"));

        Cylinder vaultDoor = new Cylinder(110, 28);
        vaultDoor.setMaterial(navyAlloy);
        vaultDoor.getTransforms().add(new Rotate(90, Rotate.X_AXIS));

        Box handwheelBar = new Box(140, 14, 16);
        handwheelBar.setMaterial(goldMaterial);
        handwheelBar.setTranslateZ(-20);

        Box handwheelCross = new Box(14, 140, 16);
        handwheelCross.setMaterial(goldMaterial);
        handwheelCross.setTranslateZ(-20);

        PointLight keyLight = new PointLight(Color.web("#FFF7ED"));
        keyLight.setTranslateX(180);
        keyLight.setTranslateY(-140);
        keyLight.setTranslateZ(-320);

        PointLight cyanRim = new PointLight(Color.web("#22D3EE"));
        cyanRim.setTranslateX(-180);
        cyanRim.setTranslateY(120);
        cyanRim.setTranslateZ(-260);

        assembly.getChildren().addAll(vaultDoor, handwheelBar, handwheelCross, keyLight, cyanRim);

        RotateTransition spin = new RotateTransition(Duration.seconds(12), assembly);
        spin.setAxis(Rotate.Y_AXIS);
        spin.setFromAngle(0);
        spin.setToAngle(360);
        spin.setCycleCount(Animation.INDEFINITE);
        spin.play();

        return assembly;
    }

    public static void main(String[] args) {
        launch(args);
    }
}
