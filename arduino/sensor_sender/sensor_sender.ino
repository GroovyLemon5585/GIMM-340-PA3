#include <WiFiS3.h>
#include <DHT.h>

// Install the Adafruit DHT sensor library and Adafruit Unified Sensor.
// Connect the DHT11 data pin to pin 8.
char ssid[] = "YOUR_WIFI_NAME";
char pass[] = "YOUR_WIFI_PASSWORD";

char server[] = "3.12.120.228";
int port = 3000;

const int trigPin = 9;
const int echoPin = 10;
const int dhtPin = 8;

DHT dht(dhtPin, DHT11);
WiFiClient client;

void sendDistance(int distance, float temperature, float humidity) {
  String jsonData = "{\"distance\":" + String(distance);
  if (!isnan(temperature) && !isnan(humidity)) {
    jsonData += ",\"temperature\":" + String(temperature, 1);
    jsonData += ",\"humidity\":" + String(humidity, 1);
  }
  jsonData += "}";

  if (client.connect(server, port)) {
    client.println("POST /api/sensor HTTP/1.1");
    client.println("Host: 3.12.120.228");
    client.println("Content-Type: application/json");
    client.print("Content-Length: ");
    client.println(jsonData.length());
    client.println("Connection: close");
    client.println();
    client.print(jsonData);

    unsigned long start = millis();
    while (client.connected() && millis() - start < 3000) {
      while (client.available()) {
        char c = client.read();
        Serial.write(c);
      }
    }
    Serial.println();
    client.stop();
  } else {
    Serial.println("Connection failed.");
  }
}

void setup() {
  Serial.begin(9600);
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  dht.begin();

  while (!Serial);

  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("Wi-Fi module not found.");
    while (true);
  }

  Serial.println("Connecting to Wi-Fi...");
  while (WiFi.status() != WL_CONNECTED) {
    WiFi.begin(ssid, pass);
    delay(10000);
  }

  Serial.println("Connected!");
  Serial.print("IP Address: ");
  Serial.println(WiFi.localIP());
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    WiFi.begin(ssid, pass);
    delay(10000);
    return;
  }

  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  long duration = pulseIn(echoPin, HIGH, 30000);
  int distanceCm = duration * 0.0343 / 2;
  int distanceInches = distanceCm / 2.54;

  Serial.print("Distance: ");
  Serial.print(distanceCm);
  Serial.print(" cm  |  ");
  Serial.print(distanceInches);
  Serial.println(" inches");

  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("DHT11 reading failed.");
  } else {
    Serial.print("Temperature: ");
    Serial.print(temperature);
    Serial.println(" C");
    Serial.print("Humidity: ");
    Serial.print(humidity);
    Serial.println(" %");
  }

  if (distanceCm > 0) {
    sendDistance(distanceCm, temperature, humidity);
  }

  delay(5000);
}
