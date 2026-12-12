package com.aid.runtime.assistant;

import com.aid.runtime.tool.SharedContextReadV2ToolProvider;
import com.aid.runtime.tool.SharedContextRuntimeToolProvider;
import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONArray;
import com.alibaba.fastjson2.JSONObject;
import com.alibaba.fastjson2.schema.JSONSchema;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class NativeContextDemandProjectionTest {
    private static final String TOOL_REFERENCE = "a".repeat(64);
    private static final String SKILL_REFERENCE = "b".repeat(64);
    private static final String UNPUBLISHED_REFERENCE = "c".repeat(64);

    @Test
    void onlyPublishedContractReferencesAreAcceptedByTheProviderSchemaAndDecisionParser() {
        JSONObject context = JSONObject.of(
                "toolCatalog", JSONArray.of(JSONObject.of("contractRef", TOOL_REFERENCE,
                        "schemaDigest", UNPUBLISHED_REFERENCE)),
                "skillCatalog", JSONArray.of(JSONObject.of("contractRef", SKILL_REFERENCE)));

        for (String reader : new String[]{SharedContextRuntimeToolProvider.CODE, SharedContextReadV2ToolProvider.CODE}) {
            JSONObject template = JSONObject.of("toolCode", reader);
            JSONObject bindings = bindings(template);
            JSONObject definition = definition(reader);
            JSONObject originalSchema = definition.getJSONObject("inputSchema");
            NativeContextDemandProjection.bindContractReferences(context, tools(definition), bindings);

            JSONArray references = bindings.getJSONArray(NativeContextDemandProjection.CONTRACT_REFERENCES);
            assertEquals(JSONArray.of(TOOL_REFERENCE, SKILL_REFERENCE), references);
            assertTrue(NativeContextDemandProjection.validContractReferences(references));
            assertFalse(originalSchema.getJSONObject("properties").getJSONObject("contractRef").containsKey("enum"));

            JSONSchema schema = JSONSchema.of(definition.getJSONObject("inputSchema"));
            assertTrue(schema.validate(contractRead(TOOL_REFERENCE)).isSuccess());
            assertTrue(schema.validate(contractRead(SKILL_REFERENCE)).isSuccess());
            assertFalse(schema.validate(contractRead(UNPUBLISHED_REFERENCE)).isSuccess());
            assertTrue(NativeContextDemandProjection.allowsContractRead(bindings, template, contractRead(TOOL_REFERENCE)));
            assertFalse(NativeContextDemandProjection.allowsContractRead(bindings, template, contractRead(UNPUBLISHED_REFERENCE)));
        }
    }

    @Test
    void absentCatalogReferencesDisableContractReadsButKeepHistoryAndOldArchives() {
        String reader = SharedContextReadV2ToolProvider.CODE;
        JSONObject template = JSONObject.of("toolCode", reader);
        JSONObject archive = bindings(template);
        JSONObject definition = definition(reader);
        JSONObject history = JSONObject.of("operation", "MESSAGES", "offset", 0);

        assertTrue(NativeContextDemandProjection.allowsContractRead(archive, template, contractRead(TOOL_REFERENCE)));
        NativeContextDemandProjection.bindContractReferences(new JSONObject(), tools(definition), archive);

        assertTrue(NativeContextDemandProjection.allowsContractRead(archive, template, history));
        assertFalse(NativeContextDemandProjection.allowsContractRead(archive, template, contractRead(TOOL_REFERENCE)));
        JSONSchema schema = JSONSchema.of(definition.getJSONObject("inputSchema"));
        assertTrue(schema.validate(history).isSuccess());
        assertFalse(schema.validate(contractRead(TOOL_REFERENCE)).isSuccess());
    }

    private static JSONObject bindings(JSONObject template) {
        return tools(JSONObject.of("name", "read_context", "action", "TOOL", "payloadTemplate", template));
    }

    private static JSONObject definition(String reader) {
        String input = SharedContextRuntimeToolProvider.descriptorForCode(reader).inputSchema();
        return JSONObject.of("name", "read_context", "inputSchema", JSON.parseObject(input));
    }

    private static JSONObject tools(JSONObject item) {
        return JSONObject.of("tools", JSONArray.of(item));
    }

    private static JSONObject contractRead(String reference) {
        return JSONObject.of("operation", "CONTRACT", "contractRef", reference, "offset", 0);
    }
}
