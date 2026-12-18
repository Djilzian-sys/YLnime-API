const express = require("express");
const controller = require("../controller/authController");

const router = express.Router();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

router.post("/register", asyncRoute(controller.register));
router.post("/login", asyncRoute(controller.login));
router.post("/refresh", asyncRoute(controller.refresh));
router.post("/password-reset", asyncRoute(controller.passwordReset));

module.exports = router;
