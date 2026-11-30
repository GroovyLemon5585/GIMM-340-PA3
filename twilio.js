import "dotenv/config";
import twilio from "twilio";

let client;

function getTwilioClient() {
    const requiredVariables = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"];
    const missingVariables = requiredVariables.filter((name) => !process.env[name]);

    if (missingVariables.length > 0) {
        throw new Error(`Missing Twilio environment variables: ${missingVariables.join(", ")}`);
    }

    if (!client) {
        client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    }

    return client;
}

export async function sendSMS({ to, from, body }) {
    if (!to || !from || !body) {
        throw new Error("SMS requires a destination number, sender number, and message body.");
    }

    return getTwilioClient().messages.create({ to, from, body });
}
