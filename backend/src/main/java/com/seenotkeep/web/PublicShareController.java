package com.seenotkeep.web;

import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.seenotkeep.share.ShareService;
import com.seenotkeep.share.ShareService.StatusView;
import com.seenotkeep.share.ShareStatus;
import com.seenotkeep.share.ViewService;
import com.seenotkeep.share.ViewService.OpenResult;

/** Recipient-side endpoints. The status check never counts a view; only /open does. */
@RestController
@RequestMapping("/api/s")
public class PublicShareController {

    private final ShareService shareService;
    private final ViewService viewService;

    public PublicShareController(ShareService shareService, ViewService viewService) {
        this.shareService = shareService;
        this.viewService = viewService;
    }

    @GetMapping("/{id}")
    public ResponseEntity<StatusView> status(@PathVariable("id") String id) {
        StatusView view = shareService.status(id);
        HttpStatus code = view.status() == ShareStatus.NOT_FOUND ? HttpStatus.NOT_FOUND : HttpStatus.OK;
        return ResponseEntity.status(code).body(view);
    }

    @PostMapping("/{id}/open")
    public ResponseEntity<?> open(@PathVariable("id") String id, HttpServletRequest request) {
        return switch (viewService.open(id, ClientInfo.from(request))) {
            case OpenResult.Granted g -> ResponseEntity.ok(Map.of("iv", g.iv(), "blob", g.blob()));
            case OpenResult.Denied d -> ResponseEntity.status(HttpStatus.GONE).body(Map.of("status", d.status()));
            case OpenResult.NotFound n -> ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("status", ShareStatus.NOT_FOUND));
        };
    }
}
