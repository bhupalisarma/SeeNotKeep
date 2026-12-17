package com.seenotkeep.web;

import java.io.IOException;
import java.net.URI;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.seenotkeep.share.ManageService;
import com.seenotkeep.share.ManageService.ManageView;
import com.seenotkeep.share.ShareService;
import com.seenotkeep.share.ShareService.CreateCommand;
import com.seenotkeep.share.ShareService.Created;

/** Owner-side endpoints: create, view details and access log, revoke. */
@RestController
@RequestMapping("/api/shares")
public class ShareController {

    static final String MANAGE_TOKEN_HEADER = "X-Manage-Token";

    private final ShareService shareService;
    private final ManageService manageService;

    public ShareController(ShareService shareService, ManageService manageService) {
        this.shareService = shareService;
        this.manageService = manageService;
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Created> create(@RequestPart("blob") MultipartFile blob,
                                          @RequestParam("iv") String iv,
                                          @RequestParam("recipient") String recipient,
                                          @RequestParam("purpose") String purpose,
                                          @RequestParam("expiresAt") String expiresAt,
                                          @RequestParam(value = "maxViews", required = false) Integer maxViews)
            throws IOException {
        Created created = shareService.create(
                new CreateCommand(blob.getBytes(), iv, recipient, purpose, expiresAt, maxViews));
        return ResponseEntity.created(URI.create("/api/shares/" + created.id())).body(created);
    }

    @GetMapping("/{id}")
    public ManageView details(@PathVariable("id") String id,
                              @RequestHeader(value = MANAGE_TOKEN_HEADER, required = false) String token) {
        return manageService.details(id, token).orElseThrow(ShareController::notFound);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> revoke(@PathVariable("id") String id,
                                       @RequestHeader(value = MANAGE_TOKEN_HEADER, required = false) String token) {
        if (!manageService.revoke(id, token)) {
            throw notFound();
        }
        return ResponseEntity.noContent().build();
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Share not found");
    }
}
