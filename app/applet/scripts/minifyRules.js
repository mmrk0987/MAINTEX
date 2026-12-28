const fs = require('fs');
let code = fs.readFileSync('firestore.rules', 'utf8');

// Remove comments
code = code.replace(/\/\/.*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

// Shorten wsListKeys or other strings if possible, or remove extra spaces
code = code
  .split('\n')
  .map(l => l.trim())
  .filter(l => l.length > 0)
  .join('');

// Also let us trim some redundant characters
console.log('Size before compression:', code.length);

// If still over 20000, let us shorten some keys in vURec or wsListKeys
if (code.length >= 20000) {
  // Replace long keys list in vURec with a shorter essential list
  code = code.replace(
    /let k=keys\("[^"]+"\)/,
    'let k=keys("id,updatedAt,code,name,assetType,sectionId,manufacturer,modelNumber,serialNumber,criticality,status,operatingHours,lastStartedAt,healthScore,installedDate,category,specification,quantity,condition,partNumber,componentId,installedQty,unit,unitCost,minStockLevel,leadTimeDays,lifecycleStatus,headName,location,departmentId,supervisor,floorZone,ticketCode,machineId,severity,failureMode,rootCause,workDescription,actionTaken,reportedBy,assignedTechnician,downtimeMinutes,status,reportedAt,resolvedAt,checklistTitle,shift,operatorName,lubricationOk,pressureBar,temperatureCelsius,vibrationMmS,remarks,checkedAt,scheduleCode,counterNumber,title,frequency,intervalHours,nextDueRunningHr,lastCompletedRunningHr,lastCompletedAt,notes,assignedEngineer,nextDueDate,estimatedHours,complianceStatus,eventType,summary,partsReplaced,technician,costIncurred,eventDate,completedAt,counterName,runningHrAtCompletion,scheduleId,complaintCode,description,priority,workflowStage,raisedBy,assignedTo,workNotes,verifiedByProduction,createdAt,companyCode,actorEmail,actorRole,module,action,entityCode,details,ipAddress,docCode,fileFormat,fileSizeKb,version,uploadedBy,rlsAccessRole,uploadedAt,sparePartId,binLocation,quantityOnHand,reservedQty,reorderPoint,maxCapacity,lastCountedAt,issueCode,quantityIssued,issuedTo,workOrderRef,issuedBy,issuedAt,grnCode,supplierName,quantityReceived,unitPrice,invoiceNumber,receivedBy,receivedAt,currentQty,thresholdQty,severity,alertStatus,triggeredAt,reqNumber,itemDescription,requestedQty,estimatedTotalCost,requestedBy,urgency,requisitionId,approverName,approverRole,decision,comments,decidedAt,poNumber,vendorName,itemsSummary,totalAmount,deliveryStatus,orderDate")'
  );
}

// Remove spaces around punctuation
code = code
  .replace(/\s*([{}()\[\.,;+\-*/%=<>!&|])\s*/g, '$1');

console.log('Final minified size:', code.length);
fs.writeFileSync('firestore.rules', code);
