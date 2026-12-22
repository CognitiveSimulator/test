#requires -Version 7.4
# 仅依赖 PowerShell。各反例从可通过的分片单独改动一个约束，调用实际校验入口。
$ErrorActionPreference = 'Stop'
$validator = Join-Path $PSScriptRoot 'validate.ps1'
$passed = 0

function Assert-ModuleCase($Name, $Body, [switch]$Reject, [switch]$Warn, [string[]]$Contains, [string]$ExpectedTags) {
    $json = if ($Body -is [string]) { $Body } else {
        ConvertTo-Json -InputObject (@{ schemaVersion = 1; namespace = 'qa' } + $Body) -Depth 32 -Compress
    }
    [IO.File]::WriteAllText($fixture, $json)
    $failure = $null
    try { $output = @(& $validator -Directory $scratch.FullName -ShowSkillTags:([bool]$ExpectedTags) 3>&1) }
    catch { $failure = $_.Exception.Message }

    if ($Reject) {
        if (!$failure) { throw "[$Name] 应拒绝，实际通过" }
        foreach ($part in $Contains) {
            if (!$failure.Contains($part)) { throw "[$Name] 错误缺少 $part，实际为 $failure" }
        }
    } else {
        if ($failure) { throw "[$Name] 应通过，实际为 $failure" }
        $warnings = @($output | Where-Object { $_ -is [System.Management.Automation.WarningRecord] })
        if (($warnings.Count -gt 0) -ne $Warn.IsPresent) { throw "[$Name] 告警不符，实际 $($warnings.Count) 条 $warnings" }
        if ($ExpectedTags -and $output -cnotcontains "qa:skill.echo  $ExpectedTags") {
            throw "[$Name] 整卡检索标签应为 $ExpectedTags，实际为 $output"
        }
    }
    $script:passed++
}

function New-PassiveCase($Passive, [switch]$Talent) {
    if ($Talent) {
        return @{ talents = @(@{ id = 'qa:talent.test'; name = '测试'; heroId = 'hero'; passive = $Passive }) }
    }
    return @{ relics = @(@{ id = 'qa:relic.test'; name = '测试'; rarity = 'rare'; maxStacks = 1; weight = 1; passive = $Passive }) }
}

function New-TriggerCase($Event, $Action, $Weight = $null, $Block, $Skill, $When) {
    $trigger = @{ id = 'fire'; event = $Event; effects = @($Action) }
    if ($null -ne $Weight) { $trigger.useKillWeight = $Weight }
    if ($When) { $trigger.when = @($When) }
    $pack = New-PassiveCase @{ triggers = @($trigger) }
    if ($Block) { $pack.effects = @(@{ id = 'qa:effect.shared'; effects = @($Block) }) }
    if ($Skill) {
        $pack.skills = @(@{
            id = 'qa:skill.echo'; name = '回响'; school = 'void'; tags = @('skill'); tier = 1
            kind = 'derived'; energyCost = 5; castAnchor = 'self'; imitable = $true; effects = @($Skill)
        })
    }
    return $pack
}

& $validator -Directory (Join-Path $PSScriptRoot 'examples')
$scratch = [IO.Directory]::CreateTempSubdirectory('module-tests-')
$fixture = Join-Path $scratch.FullName 'case.json'
try {
    foreach ($stat in 'activeSlotCount', 'projCountBonus', 'pierceBonus', 'bounceBonus',
                      'maxSummonCapBonus', 'freeRerollsPerWave', 'removalCandidateBonus') {
        $mod = @{ stat = $stat; op = 'flat'; value = 1; scope = 'global' }
        $mods = New-PassiveCase @{ modifiers = @($mod) }
        Assert-ModuleCase "$stat 整数 flat" $mods
        $mod.value = 1.5
        Assert-ModuleCase "$stat 小数" $mods -Reject
        $mod.value = 1
        foreach ($op in 'incPct', 'morePct') {
            $mod.op = $op
            Assert-ModuleCase "$stat $op" $mods -Reject
        }

        $grow = @{ type = 'growStat'; stat = $stat; delta = 1; cap = 3 }
        $rule = @{ id = 'gain'; phase = 1; source = 'currentGold'; perSource = 10; target = $stat; targetOp = 'flat'; ratio = 1; maxBonusCap = 3 }
        $conversion = New-PassiveCase @{ conversions = @($rule) }
        $slot = $stat -eq 'activeSlotCount'
        Assert-ModuleCase "$stat 成长" (New-TriggerCase onAcquire $grow) -Reject:$slot
        Assert-ModuleCase "$stat 转化" $conversion -Reject:$slot
        if ($slot) { continue }
        foreach ($key in 'delta', 'cap') {
            $bad = $grow.Clone()
            $bad[$key] = 1.5
            Assert-ModuleCase "$stat 成长 $key" (New-TriggerCase onAcquire $bad) -Reject
        }
        foreach ($key in 'ratio', 'maxBonusCap', 'targetOp') {
            $bad = $rule.Clone()
            $bad[$key] = if ($key -eq 'targetOp') { 'incPct' } else { 1.5 }
            Assert-ModuleCase "$stat 转化 $key" (New-PassiveCase @{ conversions = @($bad) }) -Reject
        }
    }

    $lock = @{ id = 'lock'; phase = 2; source = 'projCountBonus'; perSource = 1; target = 'attackPower'; targetOp = 'flat'; ratio = 1 }
    $lock.lockSourceTo = 1
    Assert-ModuleCase '离散来源锁整数' (New-PassiveCase @{ conversions = @($lock) })
    $lock.lockSourceTo = 1.5
    Assert-ModuleCase '离散来源锁小数' (New-PassiveCase @{ conversions = @($lock) }) -Reject
    $lock.source = 'maxHp'
    foreach ($hp in 0, 1, 2, 9, 10, 12) {
        $lock.lockSourceTo = $hp
        $passive = @{ conversions = @($lock) }
        Assert-ModuleCase "天赋锁 $hp 血" (New-PassiveCase $passive -Talent) -Reject:($hp -lt 10 -and $hp -ne 1)
        Assert-ModuleCase "遗物锁 $hp 血" (New-PassiveCase $passive) -Reject:($hp -lt 10)
    }

    $use = @{ type = 'use'; effectId = 'qa:effect.shared' }
    $cast = @{ type = 'castSkill'; skillId = 'qa:skill.echo' }
    $enqueue = @{ type = 'enqueueDerived'; skillId = 'qa:skill.echo' }
    $heal = @{ type = 'heal'; amount = 1 }
    $growth = @{ type = 'growStat'; stat = 'armor'; delta = 1; cap = 10 }
    $scene = @{ type = 'applyStatus'; statusId = 'shock'; stacks = 1; target = @{ radiusPx = 20; limit = 3 } }
    $damage = @{ damageTrack = 'magic'; scalings = @(@{ stat = 'spellPower'; coeff = 1 }) }
    $poison = @{ type = 'applyStatus'; target = 'eventTarget'; statusId = 'poison'; stacks = 1; tickDamage = $damage }
    $summon = @{ type = 'summon'; damage = $damage; rangePx = 30; durationSec = 10; attackIntervalSec = 1 }
    Assert-ModuleCase '共享块的中毒固有标签' (New-TriggerCase onAcquire $heal -Skill $use -Block $poison) -ExpectedTags 'dot, magic, poison, skill, venom'
    Assert-ModuleCase '召唤固有标签不含轨道' (New-TriggerCase onAcquire $heal -Skill $summon) -ExpectedTags 'skill, summon'
    $separate = New-TriggerCase onAcquire $heal -Skill @(
        @{ type = 'castSkill'; skillId = 'qa:skill.lantern' }
        @{ type = 'enqueueDerived'; skillId = 'qa:skill.lantern' }
    )
    $separate.skills += (New-TriggerCase onAcquire $heal -Skill $summon).skills
    $separate.skills[1].id = 'qa:skill.lantern'
    Assert-ModuleCase '不继承复制与入队目标的标签' $separate -ExpectedTags 'skill'
    Assert-ModuleCase '非击杀事件禁止权重' (New-TriggerCase onCast $scene $false) -Reject
    Assert-ModuleCase '场面动作默认不加权' (New-TriggerCase onKill $scene)
    Assert-ModuleCase '场面动作允许显式不加权' (New-TriggerCase onKill $scene $false)
    foreach ($benefit in $heal, $growth) {
        Assert-ModuleCase "击杀 $($benefit.type) 缺权重" (New-TriggerCase onKill $benefit) -Reject
        Assert-ModuleCase "击杀 use 缺权重 $($benefit.type)" (New-TriggerCase onKill $use -Block $benefit) -Reject
        Assert-ModuleCase "击杀复制禁用权重 $($benefit.type)" (New-TriggerCase onKill $cast $false -Skill $use -Block $benefit) -Reject
        Assert-ModuleCase "击杀复制启用权重 $($benefit.type)" (New-TriggerCase onKill $cast $true -Skill $use -Block $benefit)
    }

    $charge = @{ type = 'charge'; slots = 'others'; amount = 1 }
    $buff = @{ type = 'buff'; durationSec = 1; modifier = @{ stat = 'slotDmgPct'; scope = 'selfSlot'; op = 'flat'; value = 0.2 } }
    foreach ($local in $charge, $buff) {
        Assert-ModuleCase "独立块显式复制缺槽 $($local.type)" (New-TriggerCase onAcquire $heal -Block $cast -Skill $local) -Reject -Contains 'slotId', 'qa:effect.shared', 'qa:skill.echo'
        Assert-ModuleCase "获取时缺槽 $($local.type)" (New-TriggerCase onAcquire $local) -Reject
        Assert-ModuleCase "原卡有槽 $($local.type)" (New-TriggerCase onCast $use -Block $local)
        Assert-ModuleCase "复制失去槽 $($local.type)" (New-TriggerCase onCast $cast -Skill $use -Block $local) -Reject
        Assert-ModuleCase "衍生牌重新有槽 $($local.type)" (New-TriggerCase onAcquire $enqueue -Skill $use -Block $local)
        $mixed = New-TriggerCase onCast $use -Block $local
        $mixed.relics[0].passive.triggers += @{ id = 'take'; event = 'onAcquire'; effects = @($use) }
        Assert-ModuleCase "先有槽后无槽 $($local.type)" $mixed -Reject
    }

    $rank = @{ type = 'targetRank'; rank = 'elite' }
    $status = @{ type = 'targetStatus'; statusId = 'burn' }
    Assert-ModuleCase '无目标时检查阶级' (New-TriggerCase onBookBought $scene -When $rank) -Warn
    Assert-ModuleCase '无目标时检查状态' (New-TriggerCase onWaveStart $scene -When $status) -Warn
    Assert-ModuleCase '范围内逐目标检查' (New-TriggerCase onWaveStart ($scene + @{ when = @($rank, $status) }))
    foreach ($condition in @{ type = 'sourceTag'; tag = 'skill' }, @{ type = 'skillSchool'; school = 'void' }) {
        Assert-ModuleCase "买书缺少 $($condition.type)" (New-TriggerCase onBookBought $scene -When $condition) -Warn
        Assert-ModuleCase "删牌保留 $($condition.type)" (New-TriggerCase onSkillRemoved $scene -When $condition)
    }
    Assert-ModuleCase '击杀可查死亡快照' (New-TriggerCase onKill $scene -When @($rank, $status))
    $scene.target = 'eventTarget'
    Assert-ModuleCase '击杀不能再给死者施加状态' (New-TriggerCase onKill $scene -When @($rank, $status)) -Warn
    Assert-ModuleCase '无目标时直接选事件目标' (New-TriggerCase onAcquire $use -Block $scene) -Warn

    Assert-ModuleCase '跨动作引用环' (New-TriggerCase onCast $cast -Skill $use -Block $cast) -Reject -Contains 'qa:skill.echo', 'qa:effect.shared'
    Assert-ModuleCase '错误定位' (New-TriggerCase onAcquire @{ type = 'heal'; amount = -1 }) -Reject -Contains 'case.json', 'qa:relic.test', 'amount'
    $invalid = New-TriggerCase onAcquire @{ type = 'grantGold'; amount = -2 } -Skill @{ type = 'charge'; amount = -1; slots = 'others' }
    Assert-ModuleCase '多定义诊断' $invalid -Reject -Contains 'qa:relic.test', 'qa:skill.echo', '/skills/0/effects/0/amount', '/relics/0/passive/triggers/0/effects/0/amount'
    $duplicate = '{"schemaVersion":1,"namespace":"qa","effects":[{"id":"qa:effect.shared","effects":[{"type":"heal","amount":1,"am\u006funt":2}]}]}'
    Assert-ModuleCase '转义后重复键' $duplicate -Reject -Contains 'case.json', 'amount'
} finally {
    [IO.File]::Delete($fixture)
    [IO.Directory]::Delete($scratch.FullName)
}
Write-Output "示例和 $passed 个模块校验回归用例全部通过。"
