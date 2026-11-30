import { sendSMS } from "./twilio.js";

export const DISTANCE_ALERT_THRESHOLD_CM = 100;
export const ANGLE_ALERT_THRESHOLD_DEGREES = 15;
export const ALERT_COOLDOWN_MS = 30 * 60 * 1000;

let alertBaseline = { distance: null, angle: null };
let lastAlertTime = 0;

export function getAlertBaseline() {
    return alertBaseline;
}

export function setAlertBaseline(distance, angle) {
    alertBaseline = { distance, angle };
}

export function updateAlertBaseline(distance, angle) {
    if (distance !== undefined && distance !== null) {
        alertBaseline.distance = distance;
    }
    if (angle !== undefined && angle !== null) {
        alertBaseline.angle = angle;
    }
}

export function validateDistance(distance) {
    const distanceNum = Math.round(Number(distance));
    if (!Number.isFinite(distanceNum)) {
        return { valid: false, error: "distance must be a number" };
    }
    return { valid: true, value: distanceNum };
}

export function validateAngle(angle) {
    if (angle === undefined || angle === null) {
        return { valid: true, value: null };
    }
    const angleNum = Number(angle);
    if (!Number.isFinite(angleNum)) {
        return { valid: false, error: "angle must be a number" };
    }
    return { valid: true, value: angleNum };
}

export async function sendSensorAlert(distance, angle) {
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

export function getChangeMessages(distance, angle) {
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

    return changes;
}
