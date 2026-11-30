import "dotenv/config";
import express from "express";
import mysql from "mysql2/promise";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sendSMS } from "./twilio.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DISTANCE_ALERT_THRESHOLD_CM = 100;
const ANGLE_ALERT_THRESHOLD_DEGREES = 15;
const ALERT_COOLDOWN_MS = 30 * 60 * 1000;

const app = express();

const db = mysql.createPool({
    host: "student-databases.cvode4s4cwrc.us-west-2.rds.amazonaws.com",
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: "HUNTERANDERSON753"
});

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

let latest = { distance: null, inches: null, angle: null, time: null };
let alertBaseline = { distance: null, angle: null };
let lastAlertTime = 0;

const toInches = (cm) => Math.round((cm / 2.54) * 10) / 10;

async function sendSensorAlert(distance, angle) {
    const changes = [];

    if (Math.abs(distance - alertBaseline.distance) >= DISTANCE_ALERT_THRESHOLD_CM) {
        const changeCm = distance - alertBaseline.distance;
        changes.push(
            `distance ${changeCm > 0 ? "increased" : "decreased"} by ${Math.abs(changeCm) / 100} m`
        );
    }

    if (
        angle !== null &&
        alertBaseline.angle !== null &&
        Math.abs(angle - alertBaseline.angle) >= ANGLE_ALERT_THRESHOLD_DEGREES
    ) {
        const changeDegrees = angle - alertBaseline.angle;
        changes.push(
            `angle ${changeDegrees > 0 ? "increased" : "decreased"} by ${Math.abs(changeDegrees)} degrees`
        );
    }

    if (changes.length === 0 || Date.now() - lastAlertTime < ALERT_COOLDOWN_MS) {
        return;
    }

    lastAlertTime = Date.now();
    await sendSMS({
        body: `Sensor alert: ${changes.join("; ")}.`,
        from: process.env.TWILIO_PHONE_NUMBER,
        to: process.env.MY_PHONE_NUMBER
    });

    alertBaseline = { distance, angle: angle === null ? alertBaseline.angle : angle };
}

app.post("/api/sensor", async (req, res) => {
    console.log(req.body);
    const distance = Math.round(Number(req.body.distance));
    if (!Number.isFinite(distance)) {
        return res.status(400).json({ message: "distance must be a number" });
    }

    const angle = req.body.angle === undefined || req.body.angle === null
        ? null
        : Number(req.body.angle);
    if (angle !== null && !Number.isFinite(angle)) {
        return res.status(400).json({ message: "angle must be a number" });
    }

    latest = { distance, inches: toInches(distance), angle, time: Date.now() };

    try {
        await db.execute("INSERT INTO distance (distance) VALUES (?)", [distance]);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Database error", code: err.code });
    }

    if (alertBaseline.distance === null) {
        alertBaseline.distance = distance;
    }
    if (angle !== null && alertBaseline.angle === null) {
        alertBaseline.angle = angle;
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

app.get("/api/sensor", (req, res) => {
    res.json(latest);
});

app.get("/api/readings", async (req, res) => {
    try {
        const [rows] = await db.execute(
            "SELECT distance_id, distance FROM distance ORDER BY distance_id DESC LIMIT 1000"
        );
        res.json(rows.map((r) => ({
            id: r.distance_id,
            inches: toInches(r.distance)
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
        if (!Number.isFinite(Number(distance))) {
            return res.status(400).json({ message: "distance must be a number" });
        }
    }

    // Validate angle if provided
    if (angle !== undefined && angle !== null) {
        if (!Number.isFinite(Number(angle))) {
            return res.status(400).json({ message: "angle must be a number" });
        }
    }

    // Build message based on what changed (using thresholds)
    const changes = [];

    if (distance !== undefined && distance !== null) {
        const distanceNum = Number(distance);
        const previousDistance = alertBaseline.distance !== null ? alertBaseline.distance : distanceNum;
        const changeCm = Math.abs(distanceNum - previousDistance);
        
        if (changeCm >= DISTANCE_ALERT_THRESHOLD_CM) {
            const isIncreased = distanceNum > previousDistance;
            changes.push(
                `distance ${isIncreased ? "increased" : "decreased"} by ${changeCm} cm`
            );
        }
    }

    if (angle !== undefined && angle !== null) {
        const angleNum = Number(angle);
        const previousAngle = alertBaseline.angle !== null ? alertBaseline.angle : angleNum;
        const changeDegrees = Math.abs(angleNum - previousAngle);
        
        if (changeDegrees >= ANGLE_ALERT_THRESHOLD_DEGREES) {
            const isIncreased = angleNum > previousAngle;
            changes.push(
                `angle ${isIncreased ? "increased" : "decreased"} by ${changeDegrees} degrees`
            );
        }
    }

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

[3000].forEach((p) => {
    app.listen(p, "0.0.0.0", () => {
        console.log(`Server running on port ${p}`);
    });
});
