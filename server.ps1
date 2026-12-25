param(
    [string]$Root = $PSScriptRoot,
    [int]$Port = 8080
)

Add-Type -AssemblyName System.Web.Extensions

$dbDir = Join-Path $Root "database"
$dbPath = Join-Path $dbDir "db.json"
$uploadsDir = Join-Path $Root "uploads"

if (-not (Test-Path $dbDir)) { New-Item -ItemType Directory -Path $dbDir -Force | Out-Null }
if (-not (Test-Path $uploadsDir)) { New-Item -ItemType Directory -Path $uploadsDir -Force | Out-Null }

$jsonSerializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$jsonSerializer.MaxJsonLength = 52428800

function Get-Sha256([string]$text) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    $hash = $sha.ComputeHash($bytes)
    return ([System.BitConverter]::ToString($hash) -replace '-', '').ToLowerInvariant()
}

function New-InitialDb {
    return @{
        nextIds = @{
            member   = 2
            otp      = 1
            claim    = 1
            document = 1
            audit    = 1
        }
        policy = @{
            lowMax  = 30
            highMin = 66
        }
        members = @(
            @{
                member_id     = 1
                first_name    = "ผู้ดูแล"
                last_name     = "ระบบการเงิน"
                email         = "auditor@college.ac.th"
                phone_number  = "0800000000"
                password_hash = (Get-Sha256 "admin1234")
                is_verified   = $true
                role          = "FINANCE_AUDITOR"
                created_at    = (Get-Date).ToString("o")
            }
        )
        otp_verifications = @()
        expense_claims    = @()
        expense_documents = @()
        audit_logs        = @()
    }
}

function Load-Db {
    if (-not (Test-Path $dbPath)) {
        $init = New-InitialDb
        Save-Db $init
        return $init
    }
    $raw = [System.IO.File]::ReadAllText($dbPath, [System.Text.Encoding]::UTF8)
    if ([string]::IsNullOrWhiteSpace($raw)) {
        $init = New-InitialDb
        Save-Db $init
        return $init
    }
    $db = $jsonSerializer.DeserializeObject($raw)
    foreach ($key in @("members", "otp_verifications", "expense_claims", "expense_documents", "audit_logs")) {
        if ($null -eq $db[$key]) {
            $db[$key] = New-Object System.Collections.ArrayList
        } elseif ($db[$key] -isnot [System.Collections.ArrayList]) {
            $list = New-Object System.Collections.ArrayList
            foreach ($item in $db[$key]) { [void]$list.Add($item) }
            $db[$key] = $list
        }
    }
    if ($null -eq $db["policy"]) {
        $db["policy"] = @{ lowMax = 30; highMin = 66 }
    }
    return $db
}

function Save-Db($db) {
    $json = $db | ConvertTo-Json -Depth 10
    [System.IO.File]::WriteAllText($dbPath, $json, [System.Text.Encoding]::UTF8)
}

function Next-Id($db, [string]$key) {
    $id = [int]$db["nextIds"][$key]
    $db["nextIds"][$key] = $id + 1
    return $id
}

function Evaluate-XaiRisk($db, $memberId, [double]$amount, $docs, [string]$refOrder, [string]$travelDate) {
    $lowMax = [int]$db["policy"]["lowMax"]
    $highMin = [int]$db["policy"]["highMin"]

    # Factor 1: Amount Anomaly vs Category Baseline (30%)
    $baseline = 4000.0
    $f1 = if ($amount -le $baseline) { 10 } elseif ($amount -le 8000) { 45 } elseif ($amount -le 15000) { 75 } else { 95 }

    # Factor 2: Document Completeness (25%)
    $docCount = $docs.Count
    $hasBk111 = $false
    foreach ($d in $docs) { if ($d["doc_category"] -eq "BK111_TRANSPORT") { $hasBk111 = $true } }
    $f2 = if ($docCount -ge 2 -and $hasBk111) { 10 } elseif ($docCount -ge 2) { 25 } elseif ($docCount -eq 1 -and $amount -le 2500) { 35 } else { 70 }

    # Factor 3: Duplicate / Frequency Pattern (20%)
    $recentCount = 0
    $sameAmountCount = 0
    foreach ($c in $db["expense_claims"]) {
        if ([int]$c["member_id"] -eq [int]$memberId) {
            $recentCount++
            if ([math]::Abs([double]$c["total_amount"] - $amount) -lt 0.01) { $sameAmountCount++ }
        }
    }
    $f3 = if ($sameAmountCount -gt 0) { 80 } elseif ($recentCount -ge 4) { 60 } elseif ($recentCount -ge 2) { 30 } else { 10 }

    # Factor 4: Working Day & Reference Order Consistency (15%)
    $hasRef = -not [string]::IsNullOrWhiteSpace($refOrder)
    $isWeekend = $false
    if (-not [string]::IsNullOrWhiteSpace($travelDate)) {
        try {
            $dt = [DateTime]::Parse($travelDate)
            if ($dt.DayOfWeek -eq [DayOfWeek]::Saturday -or $dt.DayOfWeek -eq [DayOfWeek]::Sunday) {
                $isWeekend = $true
            }
        } catch {}
    }
    $f4 = if ($hasRef -and -not $isWeekend) { 10 } elseif ($hasRef -or -not $isWeekend) { 40 } else { 80 }

    # Factor 5: Claimant Trust History (10%)
    $rejectedCount = 0
    $approvedCount = 0
    foreach ($c in $db["expense_claims"]) {
        if ([int]$c["member_id"] -eq [int]$memberId) {
            if ($c["status"] -eq "REJECTED") { $rejectedCount++ }
            elseif ($c["status"] -eq "APPROVED") { $approvedCount++ }
        }
    }
    $f5 = if ($rejectedCount -gt 0) { [math]::Min(100, 50 + ($rejectedCount * 20)) } elseif ($approvedCount -ge 2) { 5 } else { 20 }

    $totalScore = [math]::Round(($f1 * 0.30) + ($f2 * 0.25) + ($f3 * 0.20) + ($f4 * 0.15) + ($f5 * 0.10), 1)

    $level = "LOW"
    $hitlRoute = "AI_AUTO_APPROVE"
    $status = "APPROVED"
    if ($totalScore -ge $highMin) {
        $level = "HIGH"
        $hitlRoute = "HITL_L2_DIRECTOR"
        $status = "WAITING_HUMAN"
    } elseif ($totalScore -gt $lowMax) {
        $level = "MEDIUM"
        $hitlRoute = "HITL_L1_FINANCE"
        $status = "WAITING_HUMAN"
    }

    $reasons = New-Object System.Collections.ArrayList
    if ($f1 -ge 45) { [void]$reasons.Add("ยอดเบิกสูงกว่าค่าเฉลี่ยหมวดค่าใช้จ่าย (${amount} บาท)") }
    if ($f2 -ge 35) {
        if (-not $hasBk111) {
            [void]$reasons.Add("มีเอกสารแนบเพียง $docCount หมวด และยังไม่มีใบสำคัญรับเงิน บก.111")
        } else {
            [void]$reasons.Add("มีเอกสารแนบเพียง $docCount หมวด")
        }
    }
    if ($f3 -ge 60) { [void]$reasons.Add("พบประวัติยอดเบิกซ้ำหรือความถี่การเบิกสูง") }
    if ($f4 -ge 40) { [void]$reasons.Add("ไม่มีเลขที่คำสั่งอ้างอิงหรือเดินทางในวันหยุด") }
    if ($f5 -ge 50) { [void]$reasons.Add("มีประวัติคำขอถูกตีกลับในระบบ") }

    $summary = if ($reasons.Count -gt 0) {
        ($reasons.ToArray() -join " | ")
    } else {
        "ผ่านเกณฑ์ AI ทุกปัจจัย (เอกสารครบถ้วนและยอดเบิกอยู่ในเกณฑ์ปกติ)"
    }

    return @{
        score     = $totalScore
        level     = $level
        hitlRoute = $hitlRoute
        status    = $status
        summary   = $summary
        factors   = @{
            amountAnomaly      = $f1
            docCompleteness    = $f2
            duplicatePattern   = $f3
            scheduleReference  = $f4
            claimantTrust      = $f5
        }
    }
}

function Read-JsonBody($request) {
    $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
    $body = $reader.ReadToEnd()
    $reader.Close()
    if ([string]::IsNullOrWhiteSpace($body)) { return @{} }
    return $jsonSerializer.DeserializeObject($body)
}

function Send-Json($response, [int]$statusCode, $data) {
    $json = $data | ConvertTo-Json -Depth 10 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $response.StatusCode = $statusCode
    $response.ContentType = "application/json; charset=utf-8"
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
    $response.Close()
}

$mimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".ico"  = "image/x-icon"
    ".pdf"  = "application/pdf"
    ".sql"  = "text/plain; charset=utf-8"
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Vocational Expense AI Server running at http://localhost:$Port/ (Root: $Root)"

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $req = $context.Request
        $res = $context.Response
        $method = $req.HttpMethod
        $path = $req.Url.AbsolutePath

        try {
            # --- API ROUTES ---
            if ($path -eq "/api/health" -and $method -eq "GET") {
                $db = Load-Db
                Send-Json $res 200 @{
                    ok      = $true
                    members = $db["members"].Count
                    claims  = $db["expense_claims"].Count
                    policy  = $db["policy"]
                }
                continue
            }

            if ($path -eq "/api/auth/register" -and $method -eq "POST") {
                $body = Read-JsonBody $req
                $firstName = [string]$body["firstName"]
                $lastName = [string]$body["lastName"]
                $email = ([string]$body["email"]).Trim().ToLowerInvariant()
                $phone = ([string]$body["phone"]).Trim()
                $password = [string]$body["password"]

                if (-not $firstName -or -not $lastName -or -not $email -or -not $phone -or -not $password) {
                    Send-Json $res 400 @{ error = "กรุณากรอกข้อมูลให้ครบทุกช่อง" }
                    continue
                }

                $db = Load-Db
                $existingVerified = $db["members"] | Where-Object { $_["email"] -eq $email -and $_["is_verified"] -eq $true }
                if ($existingVerified) {
                    Send-Json $res 409 @{ error = "อีเมลนี้เป็นสมาชิกในระบบแล้ว" }
                    continue
                }

                # Remove unverified duplicate
                $newMembers = New-Object System.Collections.ArrayList
                foreach ($m in $db["members"]) {
                    if ($m["email"] -ne $email) { [void]$newMembers.Add($m) }
                }
                $db["members"] = $newMembers

                $memberId = Next-Id $db "member"
                $member = @{
                    member_id     = $memberId
                    first_name    = $firstName.Trim()
                    last_name     = $lastName.Trim()
                    email         = $email
                    phone_number  = $phone
                    password_hash = (Get-Sha256 $password)
                    is_verified   = $false
                    role          = "STAFF"
                    created_at    = (Get-Date).ToString("o")
                }
                [void]$db["members"].Add($member)

                $otpCode = [string](Get-Random -Minimum 100000 -Maximum 999999)
                $otpId = Next-Id $db "otp"
                [void]$db["otp_verifications"].Add(@{
                    otp_id       = $otpId
                    member_id    = $memberId
                    phone_number = $phone
                    otp_code     = $otpCode
                    expires_at   = (Get-Date).AddMinutes(10).ToString("o")
                    is_used      = $false
                    created_at   = (Get-Date).ToString("o")
                })

                Save-Db $db
                Send-Json $res 201 @{
                    memberId   = $memberId
                    phone      = $phone
                    otpSimCode = $otpCode
                }
                continue
            }

            if ($path -eq "/api/auth/resend-otp" -and $method -eq "POST") {
                $body = Read-JsonBody $req
                $memberId = [int]$body["memberId"]
                $db = Load-Db
                $member = $db["members"] | Where-Object { [int]$_["member_id"] -eq $memberId } | Select-Object -First 1
                if (-not $member) {
                    Send-Json $res 404 @{ error = "ไม่พบข้อมูลสมาชิก" }
                    continue
                }
                $otpCode = [string](Get-Random -Minimum 100000 -Maximum 999999)
                $otpId = Next-Id $db "otp"
                [void]$db["otp_verifications"].Add(@{
                    otp_id       = $otpId
                    member_id    = $memberId
                    phone_number = $member["phone_number"]
                    otp_code     = $otpCode
                    expires_at   = (Get-Date).AddMinutes(10).ToString("o")
                    is_used      = $false
                    created_at   = (Get-Date).ToString("o")
                })
                Save-Db $db
                Send-Json $res 200 @{ otpSimCode = $otpCode; phone = $member["phone_number"] }
                continue
            }

            if ($path -eq "/api/auth/verify-otp" -and $method -eq "POST") {
                $body = Read-JsonBody $req
                $memberId = [int]$body["memberId"]
                $code = ([string]$body["code"]).Trim()

                $db = Load-Db
                $otp = $db["otp_verifications"] | Where-Object {
                    [int]$_["member_id"] -eq $memberId -and $_["is_used"] -eq $false
                } | Select-Object -Last 1

                if (-not $otp -or $otp["otp_code"] -ne $code) {
                    Send-Json $res 400 @{ error = "รหัส OTP ไม่ตรงกัน กรุณาลองใหม่อีกครั้ง" }
                    continue
                }

                $otp["is_used"] = $true
                foreach ($m in $db["members"]) {
                    if ([int]$m["member_id"] -eq $memberId) {
                        $m["is_verified"] = $true
                    }
                }
                Save-Db $db
                Send-Json $res 200 @{ ok = $true }
                continue
            }

            if ($path -eq "/api/auth/login" -and $method -eq "POST") {
                $body = Read-JsonBody $req
                $email = ([string]$body["email"]).Trim().ToLowerInvariant()
                $password = [string]$body["password"]

                $db = Load-Db
                $member = $db["members"] | Where-Object { $_["email"] -eq $email } | Select-Object -First 1
                if (-not $member) {
                    Send-Json $res 404 @{ error = "ไม่พบบัญชีสมาชิกนี้ กรุณากด `"สมัครสมาชิกใหม่`" ก่อนเข้าใช้งาน" }
                    continue
                }
                if (-not $member["is_verified"]) {
                    Send-Json $res 403 @{ error = "บัญชีนี้ยังไม่ได้ยืนยันตัวตนด้วย OTP" }
                    continue
                }
                if ($member["password_hash"] -ne (Get-Sha256 $password)) {
                    Send-Json $res 401 @{ error = "รหัสผ่านไม่ถูกต้อง" }
                    continue
                }

                Send-Json $res 200 @{
                    memberId  = $member["member_id"]
                    firstName = $member["first_name"]
                    lastName  = $member["last_name"]
                    email     = $member["email"]
                    role      = $member["role"]
                }
                continue
            }

            if ($path -eq "/api/policy" -and $method -eq "GET") {
                $db = Load-Db
                Send-Json $res 200 $db["policy"]
                continue
            }

            if ($path -eq "/api/policy" -and $method -eq "PUT") {
                $body = Read-JsonBody $req
                $lowMax = [int]$body["lowMax"]
                $highMin = [int]$body["highMin"]
                if ($lowMax -lt 5 -or $highMin -le $lowMax -or $highMin -gt 95) {
                    Send-Json $res 400 @{ error = "เกณฑ์คะแนนไม่ถูกต้อง (lowMax < highMin)" }
                    continue
                }
                $db = Load-Db
                $db["policy"]["lowMax"] = $lowMax
                $db["policy"]["highMin"] = $highMin

                # Re-evaluate pending/waiting claims
                $updatedCount = 0
                foreach ($c in $db["expense_claims"]) {
                    if ($c["status"] -eq "WAITING_HUMAN") {
                        $score = [double]$c["ai_risk_score"]
                        if ($score -ge $highMin) {
                            $c["ai_risk_level"] = "HIGH"
                            $c["hitl_route"] = "HITL_L2_DIRECTOR"
                        } elseif ($score -gt $lowMax) {
                            $c["ai_risk_level"] = "MEDIUM"
                            $c["hitl_route"] = "HITL_L1_FINANCE"
                        } else {
                            $c["ai_risk_level"] = "LOW"
                            $c["hitl_route"] = "AI_AUTO_APPROVE"
                            $c["status"] = "APPROVED"
                            $c["reviewed_at"] = (Get-Date).ToString("o")
                        }
                        $updatedCount++
                    }
                }
                Save-Db $db
                Send-Json $res 200 @{ ok = $true; policy = $db["policy"]; reevaluated = $updatedCount }
                continue
            }

            if ($path -eq "/api/claims" -and $method -eq "GET") {
                $db = Load-Db
                $memberFilter = $req.QueryString["memberId"]
                $enriched = New-Object System.Collections.ArrayList

                # Return newest first
                for ($i = $db["expense_claims"].Count - 1; $i -ge 0; $i--) {
                    $c = $db["expense_claims"][$i]
                    if ($memberFilter -and ([string]$c["member_id"] -ne [string]$memberFilter)) { continue }

                    $member = $db["members"] | Where-Object { [int]$_["member_id"] -eq [int]$c["member_id"] } | Select-Object -First 1
                    $docs = @($db["expense_documents"] | Where-Object { [int]$_["claim_id"] -eq [int]$c["claim_id"] })
                    $logs = @($db["audit_logs"] | Where-Object { [int]$_["claim_id"] -eq [int]$c["claim_id"] })

                    [void]$enriched.Add(@{
                        claimId      = $c["claim_id"]
                        memberId     = $c["member_id"]
                        memberName   = if ($member) { "$($member["first_name"]) $($member["last_name"])" } else { "ไม่ระบุ" }
                        title        = $c["claim_title"]
                        amount       = [double]$c["total_amount"]
                        refOrder     = $c["ref_order"]
                        travelDate   = $c["travel_date"]
                        status       = $c["status"]
                        aiRiskLevel  = $c["ai_risk_level"]
                        aiRiskScore  = [double]$c["ai_risk_score"]
                        hitlRoute    = $c["hitl_route"]
                        aiSummary    = $c["ai_summary"]
                        aiFactors    = $c["ai_factors"]
                        submittedAt  = $c["submitted_at"]
                        reviewedAt   = $c["reviewed_at"]
                        docs         = $docs
                        auditLogs    = $logs
                    })
                }
                Send-Json $res 200 @{ claims = $enriched; policy = $db["policy"] }
                continue
            }

            if ($path -eq "/api/claims" -and $method -eq "POST") {
                $body = Read-JsonBody $req
                $memberId = [int]$body["memberId"]
                $title = ([string]$body["title"]).Trim()
                $amount = [double]$body["amount"]
                $refOrder = ([string]$body["refOrder"]).Trim()
                $travelDate = ([string]$body["travelDate"]).Trim()
                $docsInput = $body["docs"]

                if (-not $memberId -or -not $title -or $amount -le 0 -or -not $docsInput -or $docsInput.Count -eq 0) {
                    Send-Json $res 400 @{ error = "ข้อมูลไม่ครบถ้วน กรุณาระบุหัวข้อ ยอดเงิน และแนบไฟล์ PDF อย่างน้อย 1 รายการ" }
                    continue
                }

                $db = Load-Db
                $claimId = Next-Id $db "claim"
                $savedDocs = New-Object System.Collections.ArrayList

                foreach ($d in $docsInput) {
                    $docId = Next-Id $db "document"
                    $origName = [System.IO.Path]::GetFileName([string]$d["fileName"])
                    $storedName = "claim_${claimId}_doc_${docId}_$origName"
                    $storedPath = Join-Path $uploadsDir $storedName

                    if ($d["base64"]) {
                        $pdfBytes = [System.Convert]::FromBase64String([string]$d["base64"])
                        [System.IO.File]::WriteAllBytes($storedPath, $pdfBytes)
                    }

                    $docRec = @{
                        document_id        = $docId
                        claim_id           = $claimId
                        member_id          = $memberId
                        doc_category       = [string]$d["category"]
                        label              = [string]$d["label"]
                        original_file_name = $origName
                        storage_path       = "uploads/$storedName"
                        file_size_bytes    = [long]$d["fileSize"]
                        mime_type          = "application/pdf"
                        uploaded_at        = (Get-Date).ToString("o")
                    }
                    [void]$db["expense_documents"].Add($docRec)
                    [void]$savedDocs.Add($docRec)
                }

                $xai = Evaluate-XaiRisk $db $memberId $amount $savedDocs $refOrder $travelDate
                $nowIso = (Get-Date).ToString("o")

                $claimRec = @{
                    claim_id      = $claimId
                    member_id     = $memberId
                    claim_title   = $title
                    total_amount  = $amount
                    ref_order     = $refOrder
                    travel_date   = $travelDate
                    status        = $xai["status"]
                    ai_risk_level = $xai["level"]
                    ai_risk_score = $xai["score"]
                    hitl_route    = $xai["hitlRoute"]
                    ai_summary    = $xai["summary"]
                    ai_factors    = $xai["factors"]
                    reviewed_by   = $null
                    submitted_at  = $nowIso
                    reviewed_at   = if ($xai["status"] -eq "APPROVED") { $nowIso } else { $null }
                }
                [void]$db["expense_claims"].Add($claimRec)

                $levelTh = if ($xai["level"] -eq "HIGH") { "ความเสี่ยงสูง" } elseif ($xai["level"] -eq "MEDIUM") { "ความเสี่ยงปานกลาง" } else { "ความเสี่ยงต่ำ" }
                $auditId = Next-Id $db "audit"
                [void]$db["audit_logs"].Add(@{
                    log_id     = $auditId
                    claim_id   = $claimId
                    actor_type = "AI"
                    actor_id   = $null
                    action     = "AI_SCORED_$($xai["hitlRoute"])"
                    comment    = "คะแนนความเสี่ยง $($xai["score"]) ($levelTh): $($xai["summary"])"
                    created_at = $nowIso
                })

                Save-Db $db
                Send-Json $res 201 @{
                    ok      = $true
                    claimId = $claimId
                    xai     = $xai
                }
                continue
            }

            if ($path -match "^/api/claims/(\d+)/review$" -and $method -eq "POST") {
                $claimId = [int]$Matches[1]
                $body = Read-JsonBody $req
                $newStatus = [string]$body["status"]
                $comment = ([string]$body["comment"]).Trim()
                $reviewerId = if ($body["reviewerId"]) { [int]$body["reviewerId"] } else { 1 }

                if ($newStatus -ne "APPROVED" -and $newStatus -ne "REJECTED") {
                    Send-Json $res 400 @{ error = "สถานะไม่ถูกต้อง" }
                    continue
                }

                $db = Load-Db
                $claim = $db["expense_claims"] | Where-Object { [int]$_["claim_id"] -eq $claimId } | Select-Object -First 1
                if (-not $claim) {
                    Send-Json $res 404 @{ error = "ไม่พบคำขอเบิกค่าใช้จ่าย" }
                    continue
                }

                $nowIso = (Get-Date).ToString("o")
                $claim["status"] = $newStatus
                $claim["reviewed_by"] = $reviewerId
                $claim["reviewed_at"] = $nowIso

                $auditId = Next-Id $db "audit"
                [void]$db["audit_logs"].Add(@{
                    log_id     = $auditId
                    claim_id   = $claimId
                    actor_type = "HUMAN"
                    actor_id   = $reviewerId
                    action     = "HUMAN_$newStatus"
                    comment    = if ($comment) { $comment } else { if ($newStatus -eq "APPROVED") { "อนุมัติโดยผู้ตรวจสอบ" } else { "ตีกลับเพื่อแก้ไขเอกสาร" } }
                    created_at = $nowIso
                })

                Save-Db $db
                Send-Json $res 200 @{ ok = $true }
                continue
            }

            if ($path -match "^/api/documents/(\d+)$" -and $method -eq "GET") {
                $docId = [int]$Matches[1]
                $db = Load-Db
                $doc = $db["expense_documents"] | Where-Object { [int]$_["document_id"] -eq $docId } | Select-Object -First 1
                if (-not $doc) {
                    Send-Json $res 404 @{ error = "Document not found" }
                    continue
                }
                $fullDocPath = Join-Path $Root ($doc["storage_path"] -replace '/', '\')
                if (-not (Test-Path $fullDocPath)) {
                    Send-Json $res 404 @{ error = "File missing on disk" }
                    continue
                }
                $bytes = [System.IO.File]::ReadAllBytes($fullDocPath)
                $res.StatusCode = 200
                $res.ContentType = "application/pdf"
                $res.AddHeader("Content-Disposition", "inline; filename=`"$($doc["original_file_name"])`"")
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
                $res.Close()
                continue
            }

            if ($path -eq "/api/claims/export" -and $method -eq "GET") {
                $db = Load-Db
                $sb = New-Object System.Text.StringBuilder
                [void]$sb.AppendLine("ClaimID,Title,Member,Amount,RiskLevel,RiskScore,HITLRoute,Status,SubmittedAt,AISummary")
                foreach ($c in $db["expense_claims"]) {
                    $member = $db["members"] | Where-Object { [int]$_["member_id"] -eq [int]$c["member_id"] } | Select-Object -First 1
                    $mName = if ($member) { "$($member["first_name"]) $($member["last_name"])" } else { "-" }
                    $t = ($c["claim_title"] -replace '"', '""')
                    $s = ($c["ai_summary"] -replace '"', '""')
                    [void]$sb.AppendLine("$($c["claim_id"]),`"$t`",`"$mName`",$($c["total_amount"]),$($c["ai_risk_level"]),$($c["ai_risk_score"]),$($c["hitl_route"]),$($c["status"]),$($c["submitted_at"]),`"$s`"")
                }
                $utf8Bom = [System.Text.Encoding]::UTF8.GetPreamble() + [System.Text.Encoding]::UTF8.GetBytes($sb.ToString())
                $res.StatusCode = 200
                $res.ContentType = "text/csv; charset=utf-8"
                $res.AddHeader("Content-Disposition", "attachment; filename=`"vocational-expense-audit.csv`"")
                $res.ContentLength64 = $utf8Bom.Length
                $res.OutputStream.Write($utf8Bom, 0, $utf8Bom.Length)
                $res.Close()
                continue
            }

            # --- STATIC FILES ---
            $reqPath = $path.TrimStart('/')
            if ([string]::IsNullOrWhiteSpace($reqPath)) { $reqPath = "index.html" }
            $safePath = $reqPath -replace '/', '\'
            $fullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $safePath))

            if ($fullPath.StartsWith([System.IO.Path]::GetFullPath($Root)) -and (Test-Path $fullPath -PathType Leaf)) {
                $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
                $contentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
                $bytes = [System.IO.File]::ReadAllBytes($fullPath)
                $res.StatusCode = 200
                $res.ContentType = $contentType
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
                $res.Close()
            } else {
                $res.StatusCode = 404
                $msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
                $res.OutputStream.Write($msg, 0, $msg.Length)
                $res.Close()
            }
        } catch {
            Send-Json $res 500 @{ error = $_.Exception.Message }
        }
    }
} finally {
    $listener.Stop()
}
