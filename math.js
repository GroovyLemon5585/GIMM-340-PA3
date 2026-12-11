import { sendSMS } from "./twilio.js";

export const DISTANCE_ALERT_THRESHOLD_CM = 100;
export const ALERT_COOLDOWN_MS = 30 * 60 * 1000;

let alertBaseline = { distance: null };
let lastAlertTime = 0;

export function getAlertBaseline() {
    return alertBaseline;
}

export function setAlertBaseline(distance) {
    alertBaseline = { distance };
}

export function updateAlertBaseline(distance) {
    if (distance !== undefined && distance !== null) {
        alertBaseline.distance = distance;
    }
}

export function validateDistance(distance) {
    const distanceNum = Math.round(Number(distance));
    if (!Number.isFinite(distanceNum)) {
        return { valid: false, error: "distance must be a number" };
    }
    return { valid: true, value: distanceNum };
}

export async function sendSensorAlert(distance) {
    const changes = [];

    if (Math.abs(distance - alertBaseline.distance) >= DISTANCE_ALERT_THRESHOLD_CM) {
        const changeCm = distance - alertBaseline.distance;
        changes.push(
            `distance ${changeCm > 0 ? "increased" : "decreased"} by ${Math.abs(changeCm) / 100} m`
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

    alertBaseline = { distance };
}

export function getChangeMessages(distance) {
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

    return changes;
}
