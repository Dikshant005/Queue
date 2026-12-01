import {generateOtp,hashOtp} from "../services/otp_service";
import assert from "assert";

// Test the generateOtp function
const otp = generateOtp();
assert.strictEqual(otp.length, 6, "OTP should be 6 digits long");
assert.match(otp, /^\d{6}$/, "OTP should only contain digits");

assert.strictEqual(hashOtp(otp), hashOtp(otp), "Hashed OTP should be consistent");

console.log("Generated OTP:", generateOtp());
console.log("Hashed OTP:", hashOtp("123456"));