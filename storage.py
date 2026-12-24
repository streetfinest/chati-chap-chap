import os
import json
import math
import re
import time
import uuid
from urllib.parse import quote

MIB = 1024 * 1024
PART_SIZE = 8 * MIB
ID = re.compile(r"^[a-f0-9]{32}$")
DEFAULT_LIMIT = 5 * 1024**3

def valid_id(value):
    return isinstance(value, str) and bool(ID.fullmatch(value))

def safe_name(value):
    if not isinstance(value, str):
        raise ValueError("Invalid filename.")
    value = value.replace("\\", "/").rsplit("/", 1)[-1].strip()
    value = "".join(c for c in value if c.isprintable() and c not in "\r\n")
    if not value or value in (".", ".."):
        raise ValueError("Invalid filename.")
    return value[:200]

def part_size(size):
    return max(PART_SIZE, math.ceil(size / 9000 / MIB)*MIB)

def expected_parts(size, chunk):
    return math.ceil(size / chunk)

def validate_parts(parts, size, chunk):
    count = expected_parts(size, chunk)
    parts = sorted(parts, key=lambda x: x["PartNumber"])
    if len(parts) != count:
        raise ValueError("Some parts are missing. Resume the upload.")
    for i, p in enumerate(parts, 1):
        expected = min(chunk, size - (i-1)*chunk)
        if p["PartNumber"] != i or p["Size"] != expected or not p.get("ETag"):
            raise ValueError("A file part is incomplete. Resume or restart.")
    return [{"PartNumber": p["PartNumber"], "ETag": p["ETag"]} for p in parts]

def new_id():
    return uuid.uuid4().hex

def disposition(name):
    return "attachment; filename=\"download\"; filename*=UTF-8''" + quote(name, safe="")

class R2Store:
    def __init__(self):
        import boto3
        from botocore.config import Config
        from botocore.exceptions import ClientError
        self.client_error = ClientError
        account = os.environ["R2_ACCOUNT_ID"]
        if not re.fullmatch(r"[a-fA-F0-9]{32}", account):
            raise ValueError("Invalid R2 account id")
        self.bucket = os.environ["R2_BUCKET"]
        self.client = boto3.client("s3", endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
            aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"], aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
            region_name="auto", config=Config(signature_version="s3v4", s3={"addressing_style":"path"},
            request_checksum_calculation="when_required", response_checksum_validation="when_required",
            connect_timeout=5, read_timeout=15, max_pool_connections=16, retries={"max_attempts": 2, "mode":"standard"}))

    def missing(self, exc):
        return str(exc.response.get("Error",{}).get("Code","")) in ("404", "NoSuchKey", "NotFound", "NoSuchUpload")

    def put_json(self, key, obj):
        self.client.put_object(Bucket=self.bucket, Key=key, Body=json.dumps(obj, ensure_ascii=False, separators=(",",":")).encode(),
                               ContentType="application/json", CacheControl="no-store")

    def get_json(self, key):
        try:
            obj = self.client.get_object(Bucket=self.bucket, Key=key)
        except self.client_error as e:
            if self.missing(e): return None
            raise
        with obj["Body"] as stream:
            raw = stream.read(256 * 1024 + 1)
        if len(raw) > 256 * 1024:
            raise ValueError("Invalid metadata object")
        return json.loads(raw)

    def get_json_version(self, key):
        try:
            obj=self.client.get_object(Bucket=self.bucket, Key=key)
        except self.client_error as e:
            if self.missing(e): return None, None
            raise
        with obj["Body"] as stream:
            raw=stream.read(256*1024+1)
        if len(raw)>256*1024:
            raise ValueError("Invalid security object")
        return json.loads(raw),obj["ETag"]

    def put_json_conditional(self,key,obj,etag):
        try:
            self.client.put_object(Bucket=self.bucket,Key=key,
                Body=json.dumps(obj,separators=(",",":")).encode(),
                ContentType="application/json",CacheControl="no-store",
                **({"IfMatch":etag} if etag else {"IfNoneMatch":"*"}))
            return True
        except self.client_error as e:
            if str(e.response.get("Error",{}).get("Code","")) in ("PreconditionFailed","412","ConditionalRequestConflict","409"):
                return False
            raise

    def keys(self, prefix, limit=1000):
        result = []
        paginator=self.client.get_paginator("list_objects_v2")
        config={"PageSize":1000}
        if limit is not None:config["MaxItems"]=limit
        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix, PaginationConfig=config):
            result.extend((o["Key"],o["LastModified"].timestamp()) for o in page.get("Contents",[]))
        return result

    def delete(self, key):
        self.client.delete_object(Bucket=self.bucket, Key=key)

    def start(self, key, filename):
        result = self.client.create_multipart_upload(Bucket=self.bucket, Key=key,
                    ContentType="application/octet-stream", ContentDisposition=disposition(filename),
                    CacheControl="private, no-store")
        return result["UploadId"]

    def sign_part(self, key, upload_id, number):
        return self.client.generate_presigned_url("upload_part",
            Params={"Bucket":self.bucket,"Key":key,"UploadId":upload_id,"PartNumber":number}, ExpiresIn=900)

    def parts(self, key, upload_id):
        result=[]
        try:
            for page in self.client.get_paginator("list_parts").paginate(Bucket=self.bucket,Key=key,UploadId=upload_id):
                result.extend(page.get("Parts",[]))
        except self.client_error as e:
            if self.missing(e):return None
            raise
        return result

    def complete(self, key, upload_id, parts):
        self.client.complete_multipart_upload(Bucket=self.bucket, Key=key,UploadId=upload_id,MultipartUpload={"Parts":parts})

    def head(self, key):
        try: return self.client.head_object(Bucket=self.bucket,Key=key)["ContentLength"]
        except self.client_error as e:
            if self.missing(e): return None
            raise

    def abort(self, key, upload_id):
        try: self.client.abort_multipart_upload(Bucket=self.bucket,Key=key,UploadId=upload_id)
        except self.client_error as e:
            if not self.missing(e): raise

    def sign_get(self, key, seconds=900):
        return self.client.generate_presigned_url("get_object",Params={"Bucket":self.bucket,"Key":key},ExpiresIn=seconds)
