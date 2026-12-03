package com.aid.model.requestlog;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.provider.audio.OfficialAudioTransport;
import com.aid.media.provider.impl.DeepSeekTextProviderClient;
import com.aid.media.provider.impl.MinimaxH3VideoProviderClient;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.junit.jupiter.api.Test;
import org.springframework.aop.aspectj.AspectJExpressionPointcut;
import org.springframework.aop.support.AopUtils;

class ModelRequestLogAspectTest {
    @Test
    void advisesProviderAdaptersWithoutProxyingFinalTransport() throws Exception {
        var advice = ModelRequestLogAspect.class.getDeclaredMethod("provider",
                ProceedingJoinPoint.class, AiModelConfigVo.class, Object.class);
        var pointcut = new AspectJExpressionPointcut();
        pointcut.setParameterNames("config", "request");
        pointcut.setParameterTypes(AiModelConfigVo.class, Object.class);
        pointcut.setExpression(advice.getAnnotation(Around.class).value());
        assertTrue(AopUtils.canApply(pointcut, DeepSeekTextProviderClient.class));
        assertTrue(AopUtils.canApply(pointcut, MinimaxH3VideoProviderClient.class));
        assertFalse(AopUtils.canApply(pointcut, OfficialAudioTransport.class));
    }
}
