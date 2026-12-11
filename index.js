import "dotenv/config";
import express from "express";
import mysql from "mysql2/promise";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sendSMS } from "./twilio.js";
import {
    DISTANCE_ALERT_THRESHOLD_CM,
    ANGLE_ALERT_THRESHOLD_DEGREES,
    validateDistance,
    validateAngle,
    sendSensorAlert,
    getChangeMessages,
    getAlertBaseline,
    updateAlertBaseline
} from "./math.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();

const db = mysql.createPool({
    host: "student-databases.cvode4s4cwrc.us-west-2.rds.amazonaws.com",
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: "HUNTERANDERSON753"
});

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/sensor", async (req, res) => {
    console.log(req.body);
    
    const distanceValidation = validateDistance(req.body.distance);
    if (!distanceValidation.valid) {
        return res.status(400).json({ message: distanceValidation.error });
    }
    const distance = distanceValidation.value;

    const angleValidation = validateAngle(req.body.angle);
    if (!angleValidation.valid) {
        return res.status(400).json({ message: angleValidation.error });
    }
    const angle = angleValidation.value;

    const { temperature = null, humidity = null } = req.body;
    if (temperature !== null && (typeof temperature !== "number" || !Number.isFinite(temperature))) {
        return res.status(400).json({ message: "temperature must be a number in Celsius" });
    }
    if (humidity !== null && (typeof humidity !== "number" || !Number.isFinite(humidity) || humidity < 0 || humidity > 100)) {
        return res.status(400).json({ message: "humidity must be a number between 0 and 100" });
    }

    try {
        await db.execute(
            "INSERT INTO final_readings (distance, temp, humidity) VALUES (?, ?, ?)",
            [distance, temperature, humidity]
        );
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Database error", code: err.code });
    }

    const baseline = getAlertBaseline();
    if (baseline.distance === null) {
        updateAlertBaseline(distance, null);
    }
    if (angle !== null && baseline.angle === null) {
        updateAlertBaseline(null, angle);
    }

    try {
        await sendSensorAlert(distance, angle);
    } catch (err) {
        console.error("Twilio SMS error:", err.message);
    }

    res.json({
        message: "Sensor data received"
    });
});

app.get("/api/sensor", async (req, res) => {
    try {
        const [rows] = await db.execute(
            "SELECT distance, temp, humidity FROM final_readings ORDER BY id DESC LIMIT 1"
        );
        if (rows.length === 0) {
            return res.json({ distance: null, temperature: null, humidity: null });
        }
        const reading = rows[0];
        res.json({
            distance: Number(reading.distance),
            temperature: reading.temp === null ? null : Number(reading.temp),
            humidity: reading.humidity === null ? null : Number(reading.humidity)
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Database error", code: err.code });
    }
});

app.get("/api/readings", async (req, res) => {
    try {
        const [rows] = await db.execute(
            "SELECT id, distance, temp, humidity FROM final_readings ORDER BY id DESC LIMIT 1000"
        );
        res.json(rows.map((r) => ({
            id: r.id,
            distance: r.distance,
            temperature: r.temp,
            humidity: r.humidity
        })));
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Database error", code: err.code });
    }
});

app.post("/api/sms", async (req, res) => {
    const { to, distance, angle } = req.body;

    if (!to) {
        return res.status(400).json({ message: "Missing required field: 'to'" });
    }

    if (typeof to !== "string") {
        return res.status(400).json({ message: "'to' must be a string" });
    }

    // Validate distance if provided
    if (distance !== undefined && distance !== null) {
        const distanceValidation = validateDistance(distance);
        if (!distanceValidation.valid) {
            return res.status(400).json({ message: distanceValidation.error });
        }
    }

    // Validate angle if provided
    if (angle !== undefined && angle !== null) {
        const angleValidation = validateAngle(angle);
        if (!angleValidation.valid) {
            return res.status(400).json({ message: angleValidation.error });
        }
    }

    const changes = getChangeMessages(distance, angle);

    if (changes.length === 0) {
        return res.status(400).json({ 
            message: `No significant changes detected (distance threshold: ${DISTANCE_ALERT_THRESHOLD_CM} cm, angle threshold: ${ANGLE_ALERT_THRESHOLD_DEGREES} degrees)` 
        });
    }

    const body = `Sensor alert: ${changes.join("; ")}.`;

    try {
        const result = await sendSMS({
            to,
            from: process.env.TWILIO_PHONE_NUMBER,
            body
        });
        res.status(200).json({ 
            message: "SMS sent successfully",
            body: body,
            sid: result.sid 
        });
    } catch (err) {
        console.error("SMS endpoint error:", err.message);
        res.status(500).json({ message: "Failed to send SMS", error: err.message });
    }
});

app.get("/api/test-db", async (req, res) => {
    try {
        console.log("Testing database connection...");
        const [rows] = await db.execute(
            "SELECT distance, temp, humidity FROM final_readings ORDER BY id DESC LIMIT 1"
        );
        console.log("Database query successful. Rows:", rows);
        res.json({ success: true, data: rows, rowCount: rows.length });
    } catch (err) {
        console.error("Database test error:", err);
        res.status(500).json({ success: false, error: err.message, code: err.code });
    }
});

app.post("/api/sms/test", async (req, res) => {
    const { distance, angle } = req.body;

    if (!process.env.MY_PHONE_NUMBER) {
        return res.status(400).json({ message: "MY_PHONE_NUMBER not configured in .env" });
    }

    let distanceToUse = distance;
    let angleToUse = angle ?? null;

    // If no distance provided, fetch the most recent from database
    if (distanceToUse === undefined || distanceToUse === null) {
        try {
            console.log("Fetching data from database...");
            const [rows] = await db.execute(
                "SELECT distance FROM final_readings ORDER BY id DESC LIMIT 1"
            );
            console.log("Database query result:", rows);
            if (rows.length === 0) {
                return res.status(400).json({ message: "No data available in database" });
            }
            distanceToUse = rows[0].distance;
            console.log("Using database values - distance:", distanceToUse, "angle:", angleToUse);
        } catch (err) {
            console.error("Database error:", err);
            return res.status(500).json({ message: "Database error", code: err.code, error: err.message });
        }
    }

    const distanceValidation = validateDistance(distanceToUse);
    if (!distanceValidation.valid) {
        return res.status(400).json({ message: distanceValidation.error });
    }

    const angleValidation = validateAngle(angleToUse);
    if (!angleValidation.valid) {
        return res.status(400).json({ message: angleValidation.error });
    }

    const changes = [];
    const distanceNum = Number(distanceToUse);
    const angleNum = angleToUse !== null ? Number(angleToUse) : null;

    changes.push(`distance: ${distanceNum} m`);
    if (angleNum !== null) {
        changes.push(`angle: ${angleNum} degrees`);
    }

    const body = `Test SMS: ${changes.join("; ")}.`;

    try {
        const result = await sendSMS({
            to: process.env.MY_PHONE_NUMBER,
            from: process.env.TWILIO_PHONE_NUMBER,
            body
        });
        res.status(200).json({ 
            message: "Test SMS sent successfully",
            body: body,
            sid: result.sid 
        });
    } catch (err) {
        console.error("Test SMS endpoint error:", err.message);
        res.status(500).json({ message: "Failed to send test SMS", error: err.message });
    }
});

[3000].forEach((p) => {
    app.listen(p, "0.0.0.0", () => {
        console.log(`Server running on port ${p}`);
    });
});
