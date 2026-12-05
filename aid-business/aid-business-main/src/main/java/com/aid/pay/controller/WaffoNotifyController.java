package com.aid.pay.controller;

import com.aid.common.annotation.Anonymous;
import com.aid.pay.service.IAidPayOrderBussinessService;
import com.aid.pay.waffo.WaffoPancake;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;

@Slf4j
@RestController
@RequiredArgsConstructor
@RequestMapping("/pay/notify")
public class WaffoNotifyController {
    private final WaffoPancake waffo;
    private final IAidPayOrderBussinessService orders;

    @Anonymous
    @PostMapping("/waffo")
    public ResponseEntity<Void> notifyPayment(HttpServletRequest request) {
        try {
            byte[] body = request.getInputStream().readNBytes(WaffoPancake.MAX_WEBHOOK_BYTES + 1);
            if (body.length > WaffoPancake.MAX_WEBHOOK_BYTES) return ResponseEntity.status(413).build();
            var payment = waffo.webhookPayment(body, request.getHeader("X-Waffo-Signature"));
            if (payment.isPresent() && !orders.handleWaffoPayment(payment.get())) {
                return ResponseEntity.status(503).build();
            }
            return ResponseEntity.ok().build();
        } catch (SecurityException invalidSignature) {
            return ResponseEntity.status(401).build();
        } catch (IOException invalidBody) {
            return ResponseEntity.badRequest().build();
        } catch (RuntimeException ex) {
            log.warn("Waffo 回调暂未处理 type={}", ex.getClass().getSimpleName());
            return ResponseEntity.status(503).build();
        }
    }
}
