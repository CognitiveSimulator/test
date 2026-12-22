# 仅在 Test-Json 失败时调用。沿用 PowerShell 自带的 JSON 库，不依赖外部模块。
function Get-ModuleSchemaErrors([string]$Json, [string]$SchemaPath) {
    try {
        $inputNode = [System.Text.Json.Nodes.JsonNode]::Parse($Json)
        # JsonNode 延迟读取对象，重复键异常通常只有键名。补充完整路径和行列。
        $settings = [Newtonsoft.Json.Linq.JsonLoadSettings]::new()
        $settings.DuplicatePropertyNameHandling = 'Error'
        [void][Newtonsoft.Json.Linq.JToken]::Parse($Json, $settings)
    } catch {
        $cause = $_.Exception.GetBaseException()
        if ($cause.Message -notmatch 'already exists') { return "JSON 解析失败，$($cause.Message)" }
        $location = $cause.Path
        if ($location -cmatch '^(talents|skills|effects|relics|hexes)\[(\d+)\]\.(?!id$)') {
            # 只为定位重读一次。若 id 本身重复，则只报告路径，避免选错定义。
            $settings.DuplicatePropertyNameHandling = 'Ignore'
            $copy = [Newtonsoft.Json.Linq.JToken]::Parse($Json, $settings)
            $id = $copy[$Matches[1]][[int]$Matches[2]]['id']
            if ($null -ne $id) { $location = "$($id.ToString()) $location" }
        }
        return "$location JSON 重复键，第 $($cause.LineNumber) 行第 $($cause.LinePosition) 列"
    }

    $text = [IO.File]::ReadAllText($SchemaPath)
    $schemaNode = [System.Text.Json.Nodes.JsonNode]::Parse($text)
    $options = [Json.Schema.EvaluationOptions]::new()
    $options.OutputFormat = 'Hierarchical'
    $report = [Json.Schema.JsonSchema]::FromText($text).Evaluate($inputNode, $options)

    function Get-ModuleFailure($result) {
        $fragment = $result.SchemaLocation.Fragment.TrimStart('#')
        if ($result.IsValid -or $fragment -match '/(if|contains|not)$') { return }
        $path = $result.InstanceLocation.ToString()
        $where = if ($path) { $path } else { '/' }
        if ($path -match '^/(talents|skills|effects|relics|hexes)/(\d+)(?:/|$)') {
            $def = $inputNode[$Matches[1]][[int]$Matches[2]]
            if ($def -is [System.Text.Json.Nodes.JsonObject] -and $null -ne $def['id']) {
                $where = "$($def['id'].ToString()) $where"
            }
        }

        $rule = $null
        [void][Json.Pointer.JsonPointer]::Parse($fragment).TryEvaluate($schemaNode, [ref]$rule)
        # 只追踪 type 命中的动作或条件，避免把其他分支的必填项当作错误。
        if ($result.HasErrors -and $result.Errors.ContainsKey('oneOf')) {
            if ($fragment -match '/(EffectSpec|conditions/items)$') {
                foreach ($branch in $result.Details) {
                    foreach ($field in $branch.Details) {
                        if ($field.IsValid -and $field.SchemaLocation.Fragment.EndsWith('/properties/type')) {
                            return Get-ModuleFailure $branch
                        }
                    }
                }
                return "$where/type 缺少或无法识别的动作或条件类型"
            }
            if ($fragment -eq '/$defs/target') {
                $target = $null
                [void]$result.InstanceLocation.TryEvaluate($inputNode, [ref]$target)
                if ($target -is [System.Text.Json.Nodes.JsonObject]) { return Get-ModuleFailure $result.Details[1] }
                return "$where 应为 eventTarget 或包含 radiusPx 和 limit 的对象"
            }
            if ($fragment.EndsWith('/source')) { return "$where 不是当前阶段允许的来源属性或计数" }
            return "$where 不符合 $fragment 的可选值或格式"
        }
        if ($rule -is [System.Text.Json.Nodes.JsonObject] -and $null -ne $rule['anyOf']) {
            return "$where 需满足至少一项 $($rule['anyOf'].ToJsonString())"
        }

        # not 命中时，JsonSchema.Net 可能只有成功的子结果，没有错误文本。
        foreach ($child in $result.Details) {
            if ($child.IsValid -and $child.SchemaLocation.Fragment.EndsWith('/not')) {
                if ($null -ne $rule['not']['required']) { "$where/$($rule['not']['required'][0].ToString()) 当前条件下禁止填写" }
                else { "$where 当前条件下不允许此值" }
            } else {
                Get-ModuleFailure $child
            }
        }
        if (!$result.HasErrors) { return }
        foreach ($errorEntry in $result.Errors.GetEnumerator()) {
            if ($fragment.EndsWith('/additionalProperties')) { "$where 未知字段"; continue }
            switch ($errorEntry.Key) {
                'not' { continue }
                'required' {
                    $obj = $null
                    [void]$result.InstanceLocation.TryEvaluate($inputNode, [ref]$obj)
                    foreach ($field in $rule['required']) {
                        if (!$obj.ContainsKey($field.ToString())) { "$($where.TrimEnd('/'))/$field 缺少必填字段" }
                    }
                }
                'contains' { "$where 必须包含 $($rule['contains'].ToJsonString())" }
                'const' { "$where 必须为 $($rule['const'].ToJsonString())" }
                'enum' {
                    if ($rule['enum'].Count -le 12) { "$where 允许值为 $($rule['enum'].ToJsonString())" }
                    else { "$where 不在 $fragment 的允许值中" }
                }
                default { "$where $($errorEntry.Key) $($errorEntry.Value)" }
            }
        }
    }
    Get-ModuleFailure $report | Select-Object -Unique
}
